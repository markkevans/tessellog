import { openCheckpoint, parsePolicy, type Policy } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import {
  AppenderOptionsSchema,
  createAppender,
  createMemoryDriver,
  tlogTilesLayout,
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
  WITNESS_ONE_COSIGNATURE_VKEY,
  WITNESS_ONE_COSIGNER_SKEY,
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
    ["a zero batch size", { batching: { writeAtSize: 0 } }, "batching.writeAtSize: Too small: expected number to be >0"],
    ["a fractional batch size", { batching: { writeAtSize: 1.5 } }, "batching.writeAtSize: Invalid input: expected int, received number"],
    ["a negative batch age", { batching: { writeAtAge: -1 } }, "batching.writeAtAge: Too small: expected number to be >=0"],
    ["a zero outstanding limit", { pushback: { maxOutstanding: 0 } }, "pushback.maxOutstanding: Too small: expected number to be >0"],
    ["an empty origin", { origin: "" }, "origin: Invalid string: must match pattern /^[^\\x00-\\x1f]+$/"],
    ["an origin spanning lines", { origin: "a\nb" }, "origin: Invalid string: must match pattern /^[^\\x00-\\x1f]+$/"],
  ])("rejects %s", (_, overrides, issue) => {
    expect(() => createAppender(validOptions(overrides))).toThrow(refusal(issue));
  });

  it("rejects additional signers whose name differs from the log signer", () => {
    expect(() =>
      createAppender(validOptions({ additionalSigners: [signerFor(WITNESS_ONE_COSIGNER_SKEY)] })),
    ).toThrow(refusal("additionalSigners: additional signer WitnessOne must be named PeterNeumann"));
  });

  it("refuses an option it doesn't know, such as the old mirroring, rather than ignoring it", () => {
    const options = { ...validOptions(), mirroring: { mirrors: [] } };
    expect(() => createAppender(options)).toThrow(refusal('Unrecognized key: "mirroring"'));
  });

  it("lists every problem, separated by semicolons", () => {
    expect(() => createAppender(validOptions({ checkpointInterval: 0, batching: { writeAtSize: 0 } }))).toThrow(
      refusal("checkpointInterval: Too small: expected number to be >0; batching.writeAtSize: Too small: expected number to be >0"),
    );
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

const policy = (): Policy => {
  const parsed = parsePolicy(`witness W ${WITNESS_ONE_COSIGNATURE_VKEY} https://w.example/\nquorum W\n`);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
};

const withoutKey = (record: object, key: string): Readonly<Record<string, unknown>> =>
  Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));

describe("rejecting options of the wrong shape from an untyped caller", () => {
  const DRIVER = "driver: driver must implement every LogDriver method";
  const SIGNER = "signer: signer must be a NoteSigner";
  const LAYOUT = "layout: layout must be an EntryLayout";
  const POLICY = "witnessing.policy: witnessing policy must come from parsePolicy";
  it.each<[string, Readonly<Record<string, unknown>>, string]>([
    ["a driver that is null", { driver: null }, DRIVER],
    ["a driver missing one method", { driver: withoutKey(createMemoryDriver(), "writeCheckpoint") }, DRIVER],
    ["a driver that can't collect garbage", { driver: withoutKey(createMemoryDriver(), "collectGarbage") }, DRIVER],
    ["a signer whose name is not text", { signer: { ...logSigner(), name: 1 } }, SIGNER],
    ["a signer whose key ID is not a number", { signer: { ...logSigner(), keyId: "1" } }, SIGNER],
    ["a signer that cannot sign", { signer: { ...logSigner(), sign: "no" } }, SIGNER],
    ["an error handler that is not a function", { onError: "log" }, "onError: onError must be a function"],
    ["a layout that is null", { layout: null }, LAYOUT],
    ["a layout without an entry limit", { layout: { ...tlogTilesLayout, maxEntryBytes: "big" } }, LAYOUT],
    ["a layout missing one function", { layout: withoutKey(tlogTilesLayout, "identity") }, LAYOUT],
    ["a policy that is null", { witnessing: { policy: null } }, POLICY],
    ["a policy without a witness list", { witnessing: { policy: { ...policy(), witnesses: "W" } } }, POLICY],
    ["a policy without a quorum", { witnessing: { policy: { ...policy(), quorum: null } } }, POLICY],
    ["a fetch that is not a function", { witnessing: { policy: policy(), fetch: "fetch" } }, "witnessing.fetch: fetch must be a function"],
    ["the old batching.maxSize name", { batching: { maxSize: 1 } }, 'batching: Unrecognized key: "maxSize"'],
    ["the old batching.maxAge name", { batching: { maxAge: 0 } }, 'batching: Unrecognized key: "maxAge"'],
    ["a publication listener that is not a function", { onPublished: "push" }, "onPublished: onPublished must be a function"],
  ])("rejects %s", (_, overrides, issue) => {
    expect(issuesFromUntypedCaller({ ...validOptions(), ...overrides })).toEqual([issue]);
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
