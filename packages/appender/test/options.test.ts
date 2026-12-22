import { openCheckpoint } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import {
  AppenderOptionsSchema,
  createAppender,
  createMemoryDriver,
  type AppenderOptions,
} from "../src/index.js";
import {
  LOG_KEY_NAME,
  logSigner,
  logVerifier,
  SECOND_LOG_SKEY,
  SECOND_LOG_VKEY,
  signerFor,
  verifierFor,
  WITNESS_SKEY,
} from "./fixtures/keys.js";

const validOptions = (overrides?: Partial<AppenderOptions>): AppenderOptions => ({
  driver: createMemoryDriver(),
  signer: logSigner(),
  ...overrides,
});

const issuesFromUntypedCaller = (options: unknown): readonly string[] => {
  const parsed = AppenderOptionsSchema.safeParse(options);
  return parsed.success ? [] : parsed.error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`);
};

const refusal = (issue: string): Error => new Error(`invalid appender options: ${issue}`);

describe("validating appender options", () => {
  it("requires a signer", () => {
    expect(issuesFromUntypedCaller({ driver: createMemoryDriver() })).toEqual(["signer: signer must be a NoteSigner"]);
  });

  it("requires a driver", () => {
    expect(issuesFromUntypedCaller({ signer: logSigner() })).toEqual(["driver: driver must implement every LogDriver method"]);
  });

  it("requires the republish interval to be at least the checkpoint interval", () => {
    expect(() =>
      createAppender(validOptions({ checkpointInterval: 10_000, checkpointRepublishInterval: 9_999 })),
    ).toThrow(refusal("checkpointRepublishInterval: republish interval must be at least the checkpoint interval"));
  });

  it.each<[string, Partial<AppenderOptions>, string]>([
    ["a zero checkpoint interval", { checkpointInterval: 0 }, "checkpointInterval: Too small: expected number to be >0"],
    ["a zero batch size", { batching: { maxSize: 0 } }, "batching.maxSize: Too small: expected number to be >0"],
    ["a fractional batch size", { batching: { maxSize: 1.5 } }, "batching.maxSize: Invalid input: expected int, received number"],
    ["a negative batch age", { batching: { maxAge: -1 } }, "batching.maxAge: Too small: expected number to be >=0"],
    ["a zero outstanding limit", { pushback: { maxOutstanding: 0 } }, "pushback.maxOutstanding: Too small: expected number to be >0"],
    ["an empty origin", { origin: "" }, "origin: Invalid string: must match pattern /^[^\\x00-\\x1f]+$/"],
    ["an origin spanning lines", { origin: "a\nb" }, "origin: Invalid string: must match pattern /^[^\\x00-\\x1f]+$/"],
  ])("rejects %s", (_, overrides, issue) => {
    expect(() => createAppender(validOptions(overrides))).toThrow(refusal(issue));
  });

  it("rejects additional signers whose name differs from the log signer", () => {
    expect(() =>
      createAppender(validOptions({ additionalSigners: [signerFor(WITNESS_SKEY)] })),
    ).toThrow(/additional signer WitnessOne must be named PeterNeumann/);
  });

  it("signs checkpoints with every additional signer", async () => {
    const appender = createAppender(
      validOptions({ additionalSigners: [signerFor(SECOND_LOG_SKEY)] }),
    );
    await appender.shutdown();
    const message = await appender.reader.readCheckpoint();
    const opened =
      message &&
      (await openCheckpoint({
        message,
        origin: LOG_KEY_NAME,
        logVerifier: logVerifier(),
        otherVerifiers: [verifierFor(SECOND_LOG_VKEY)],
      }));
    expect(opened && opened.ok && opened.value.note.verifiedSignatures.length).toBe(2);
  });
});

describe("validating antispam options", () => {
  it.each<[string, Partial<AppenderOptions>, string]>([
    ["a zero in-memory capacity", { antispam: { inMemoryEntries: 0 } }, "antispam.inMemoryEntries: Too small: expected number to be >0"],
    ["a zero pushback threshold", { antispam: { pushbackThreshold: 0 } }, "antispam.pushbackThreshold: Too small: expected number to be >0"],
  ])("rejects %s", (_, overrides, issue) => {
    expect(() => createAppender(validOptions(overrides))).toThrow(refusal(issue));
  });

  it("rejects a store that does not implement the AntispamStore contract", () => {
    expect(
      issuesFromUntypedCaller({
        ...validOptions(),
        antispam: { store: { lookup: async () => undefined } },
      }),
    ).toEqual(["antispam.store: antispam store must implement lookup, followedSize and record"]);
  });
});
