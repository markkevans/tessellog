import { createLogClient } from "@tessellog/client";
import { generateCosignerKey, parsePolicy, type Policy } from "@tessellog/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { proofFor } from "../snippets/client/make-tlog-proof.js";
import { printEntries } from "../snippets/client/stream-entries.js";
import { checkProof } from "../snippets/client/verify-tlog-proof.js";
import { withLog } from "./fixtures/served-log.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const policy = (text: string): Policy => {
  const parsed = parsePolicy(text);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
};

const unsignedWitnessPolicy = (): Policy => {
  const witness = generateCosignerKey({ name: "witness.example.com", algorithm: "ed25519" });
  if (!witness.ok) throw new Error(witness.error);
  return policy(`witness W ${witness.value.verifierKey} https://witness.example.com/\nquorum W\n`);
};

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);

const memoryStorage = () => {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
};

describe("the verifying guide's offline proofs", () => {
  it("makes a proof that the checker accepts for the entry it proves", () =>
    withLog(async ({ appender, logVerifier, add }) => {
      await add("first");
      const index = await add("second");
      const printed = vi.spyOn(console, "log").mockImplementation(() => undefined);
      const proof = await proofFor({ fetcher: appender.reader, logVerifier }, index);
      await checkProof(proof, encoded("second"), logVerifier, policy("quorum none\n"));
      expect(printed.mock.calls).toEqual([["entry 1 is in the log, and its witnesses agree"]]);
    }));

  it("refuses the proof for a different entry", () =>
    withLog(async ({ appender, logVerifier, add }) => {
      const index = await add("first");
      const proof = await proofFor({ fetcher: appender.reader, logVerifier }, index);
      await expect(checkProof(proof, encoded("forged"), logVerifier, policy("quorum none\n"))).rejects.toEqual(new Error("failed: inclusion proof does not lead to the checkpoint: calculated root does not match expected root"));
    }));

  it("refuses a proof whose checkpoint the policy's witnesses haven't cosigned", () =>
    withLog(async ({ appender, logVerifier, add }) => {
      const index = await add("first");
      const proof = await proofFor({ fetcher: appender.reader, logVerifier }, index);
      await expect(checkProof(proof, encoded("first"), logVerifier, unsignedWitnessPolicy())).rejects.toEqual(new Error("incomplete: checkpoint does not satisfy the witness policy: cosigned by no witnesses"));
    }));

  it("reports an entry the log doesn't have yet", () =>
    withLog(async ({ appender, logVerifier }) => {
      await expect(proofFor({ fetcher: appender.reader, logVerifier }, 5n)).rejects.toEqual(new Error("index 5 is outside a checkpoint of size 0"));
    }));
});

describe("the verifying guide's entry stream", () => {
  it("prints every entry from the one asked for, each proven against the latest checkpoint", () =>
    withLog(async ({ appender, logVerifier, add }) => {
      await Promise.all(["zero", "one", "two"].map(add));
      const printed = vi.spyOn(console, "log").mockImplementation(() => undefined);
      await printEntries(createLogClient({ fetcher: appender.reader, logVerifier }), 1n);
      expect(printed.mock.calls).toEqual([
        [1n, "one"],
        [2n, "two"],
      ]);
    }));
});

describe("the browser guide's record checker", () => {
  const loadChecker = async (storage: ReturnType<typeof memoryStorage>) => {
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("document", { querySelector: () => null });
    return import("../snippets/browser/check.js");
  };

  it("verifies a record over HTTP and keeps the checkpoint it trusted in local storage", () =>
    withLog(async ({ url, verifierKey, add }) => {
      const storage = memoryStorage();
      const { checkRecord } = await loadChecker(storage);
      await add("hello");
      expect(await checkRecord({ logUrl: url, logKey: verifierKey, index: "0", entry: "hello" })).toBe(
        "verified: entry 0 is in example.com/my-log (checkpoint size 1)",
      );
      expect(storage.getItem("tessellog:example.com/my-log")).toMatch(/^example\.com\/my-log\n1\n/);
    }));

  it("says why a record that isn't in the log doesn't verify", () =>
    withLog(async ({ url, verifierKey, add }) => {
      const { checkRecord } = await loadChecker(memoryStorage());
      await add("hello");
      expect(await checkRecord({ logUrl: url, logKey: verifierKey, index: "0", entry: "goodbye" })).toBe(
        "not verified: the entry is not the one at index 0: calculated root does not match expected root",
      );
    }));
});
