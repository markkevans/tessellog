import { createAppender, createMemoryDriver } from "@tessellog/appender";
import { createLogClient } from "@tessellog/client";
import { generateNoteKey, leafHash, parseSignerKey, parseVerifierKey, toHex, type Result } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { EXIT_CODES, verifyProof } from "../src/index.js";

const ORIGIN = "example.com/log";
const UNUSED_WITNESS_VKEY = "x1.example/w+404eb6e7+BI7UVG0PQqXiEvOtLy09HbMUsqo7VtvTPnfoEgtBSviu";
const UNMET_POLICY = `witness X1 ${UNUSED_WITNESS_VKEY}\nquorum X1\n`;

const unwrap = <T>(result: Result<T>): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

const entries = ["release 1.0.0", "release 1.0.1", "release 1.1.0"].map((text) => new TextEncoder().encode(text));

const entryAt = (index: number): Uint8Array => {
  const entry = entries[index];
  if (entry === undefined) {
    throw new Error(`no entry ${index}`);
  }
  return entry;
};

const loggedProof = async (index: bigint) => {
  const keys = unwrap(generateNoteKey({ name: ORIGIN }));
  const verifier = unwrap(parseVerifierKey(keys.verifierKey));
  const appender = createAppender({
    driver: createMemoryDriver(),
    signer: unwrap(parseSignerKey(keys.signerKey)),
    batching: { maxSize: entries.length, maxAge: 0 },
  });
  await Promise.all(entries.map((entry) => appender.add(entry)));
  await appender.shutdown();
  const client = createLogClient({ fetcher: appender.reader, origin: ORIGIN, logVerifier: verifier });
  return { proof: unwrap(await client.tlogProof({ index })), verifierKey: keys.verifierKey };
};

describe("verifying a tlog proof from the command line", () => {
  it("exits 0 when the entry is in the log", async () => {
    const { proof, verifierKey } = await loggedProof(1n);
    expect(await verifyProof({ proof, verifierKey, entry: entryAt(1) })).toEqual({
      exitCode: EXIT_CODES.verified,
      message: "verified: entry 1 is in example.com/log at size 3",
    });
  });

  it("accepts the leaf hash in hex instead of the entry", async () => {
    const { proof, verifierKey } = await loggedProof(2n);
    const verdict = await verifyProof({ proof, verifierKey, leafHashHex: toHex(leafHash(entryAt(2))) });
    expect(verdict.exitCode).toBe(EXIT_CODES.verified);
  });

  it("exits 1 for an entry the proof was not made for", async () => {
    const { proof, verifierKey } = await loggedProof(1n);
    expect(await verifyProof({ proof, verifierKey, entry: entryAt(0) })).toEqual({
      exitCode: EXIT_CODES.failed,
      message:
        "failed: inclusion proof does not lead to the checkpoint: calculated root does not match expected root",
    });
  });

  it("exits 2 when the cosignatures do not meet the witness policy", async () => {
    const { proof, verifierKey } = await loggedProof(1n);
    expect(await verifyProof({ proof, verifierKey, entry: entryAt(1), policy: UNMET_POLICY })).toEqual({
      exitCode: EXIT_CODES.incomplete,
      message: "incomplete: checkpoint does not satisfy the witness policy: cosigned by no witnesses",
    });
  });

  it("checks the origin it is given rather than the key's name", async () => {
    const { proof, verifierKey } = await loggedProof(1n);
    expect(await verifyProof({ proof, verifierKey, entry: entryAt(1), origin: "example.com/other" })).toEqual({
      exitCode: EXIT_CODES.failed,
      message: "failed: checkpoint origin example.com/log does not match example.com/other",
    });
  });

  it.each([
    ["an invalid verifier key", { verifierKey: "not a key" }, "cannot verify: invalid verifier key: malformed key not a key"],
    ["an invalid policy", { policy: "quorum nobody\n" }, 'cannot verify: invalid policy: quorum refers to undefined name "nobody"'],
    ["both an entry and a leaf hash", { leafHashHex: "00".repeat(32) }, "cannot verify: give either an entry or a leaf hash, not both"],
    ["a leaf hash that is not 64 hex digits", { entry: undefined, leafHashHex: "abc" }, "cannot verify: a leaf hash must be 64 hex digits"],
    ["neither an entry nor a leaf hash", { entry: undefined }, "cannot verify: give either an entry or a leaf hash"],
  ])("exits 3 for %s", async (_, overrides, message) => {
    const { proof, verifierKey } = await loggedProof(1n);
    expect(await verifyProof({ proof, verifierKey, entry: entryAt(1), ...overrides })).toEqual({
      exitCode: EXIT_CODES.couldNotRun,
      message,
    });
  });
});
