import { describe, expect, it } from "vitest";
import {
  formatTlogProof,
  leafHash,
  parsePolicy,
  parseTlogProof,
  verifyTlogProof,
  type NoteVerifier,
  type Policy,
  type TlogProof,
} from "../src/index.js";
import { acceptedCases, marshalCases, rejectedCases, signedProof } from "./fixtures/tlog-proof-vectors.js";
import { POLICY_WITNESSES as W } from "./fixtures/witnesses.js";
import { PETER_VKEY, verifierFor } from "./fixtures/keys.js";

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const GO_ERROR_MEANINGS: readonly (readonly [string, string])[] = [
  ["carriage return", "tlog proof must not contain a carriage return"],
  ["missing expected header", "tlog proof must start with a c2sp.org/tlog-proof@v1 line"],
  ["missing required index", "tlog proof must have an index line"],
  ["empty extra data", "tlog proof extra data must be non-empty canonical base64"],
  ["extra data not base64", "tlog proof extra data must be non-empty canonical base64"],
  ["leading zeros", "tlog proof index must be a decimal below 2^63 without leading zeros"],
  ["not a valid int64", "tlog proof index must be a decimal below 2^63 without leading zeros"],
  ["hash not base64", "tlog proof hashes must be canonical base64 of 32 bytes"],
  ["hash length", "tlog proof hashes must be canonical base64 of 32 bytes"],
  ["missing blank line", "tlog proof must have a blank line before the checkpoint"],
  ["missing checkpoint", "tlog proof must end with a checkpoint"],
];

const ourErrorFor = (goError: string): string => {
  const meaning = GO_ERROR_MEANINGS.find(([fragment]) => goError.includes(fragment));
  if (meaning === undefined) {
    throw new Error(`no tessellog error for Go's ${goError}`);
  }
  return meaning[1];
};

describe("writing tlog proofs (c2sp.org/tlog-proof@v1)", () => {
  it.each(marshalCases)("writes Go's bytes for a $name", ({ index, hashes, checkpoint, extra, want }) => {
    expect(decode(formatTlogProof({ index: BigInt(index), proof: hashes, checkpoint, extra }))).toBe(want);
  });

  it("omits the extra line when there is no extra data", () => {
    expect(decode(formatTlogProof({ index: 0n, proof: [], checkpoint: encode("checkpoint\n") }))).toBe(
      "c2sp.org/tlog-proof@v1\nindex 0\n\ncheckpoint\n",
    );
  });

  it.each<[string, Partial<TlogProof>, string]>([
    ["a negative index", { index: -1n }, "tlog proof index -1 is outside 0 to 2^63 - 1"],
    ["an index of 2^63", { index: 2n ** 63n }, "tlog proof index 9223372036854775808 is outside 0 to 2^63 - 1"],
    ["a hash that is not 32 bytes", { proof: [new Uint8Array(31)] }, "tlog proof hashes must be 32 bytes"],
    ["an empty checkpoint", { checkpoint: new Uint8Array() }, "tlog proof checkpoint must not be empty"],
    ["64 hashes, which no reader accepts", { proof: Array.from({ length: 64 }, () => new Uint8Array(32)) }, "tlog proof must have at most 63 hashes"],
  ])("refuses to write %s", (_, overrides, message) => {
    expect(() =>
      formatTlogProof({ index: 0n, proof: [], checkpoint: encode("checkpoint\n"), ...overrides }),
    ).toThrow(new RangeError(message));
  });
});

describe("parsing tlog proofs from untrusted bytes", () => {
  it.each(acceptedCases)("reads what Go reads from $name", ({ input, index, hashes, extra, checkpoint }) => {
    const parsed = parseTlogProof(input);
    expect(parsed.ok && parsed.value.index).toBe(index);
    expect(parsed.ok && parsed.value.proof.length).toBe(hashes);
    expect(parsed.ok && parsed.value.extra).toEqual(extra);
    expect(parsed.ok && parsed.value.checkpoint).toEqual(checkpoint);
  });

  it.each(rejectedCases)("rejects $name, as Go does", ({ input, goError }) => {
    expect(parseTlogProof(input)).toEqual({ ok: false, error: ourErrorFor(goError) });
  });

  it("reads back every hash it wrote, in order", () => {
    const proof = [new Uint8Array(32).fill(1), new Uint8Array(32).fill(2)];
    const parsed = parseTlogProof(formatTlogProof({ index: 7n, proof, checkpoint: encode("checkpoint\n") }));
    expect(parsed.ok && parsed.value.proof).toEqual(proof);
  });

  it("has no extra field when the proof has no extra line", () => {
    expect(parseTlogProof(encode("c2sp.org/tlog-proof@v1\nindex 0\n\ncheckpoint\n"))).toStrictEqual({
      ok: true,
      value: { index: 0n, proof: [], checkpoint: encode("checkpoint\n") },
    });
  });

  it("keeps a checkpoint that is not valid UTF-8 byte for byte", () => {
    const checkpoint = Uint8Array.of(0xff, 0x0a);
    const parsed = parseTlogProof(formatTlogProof({ index: 0n, proof: [], checkpoint }));
    expect(parsed.ok && parsed.value.checkpoint).toEqual(checkpoint);
  });

  const withHashLines = (count: number): Uint8Array =>
    encode(`c2sp.org/tlog-proof@v1\nindex 0\n${`${"A".repeat(43)}=\n`.repeat(count)}\ncheckpoint\n`);

  it("reads the 63 hashes a proof can need at most", () => {
    const parsed = parseTlogProof(withHashLines(63));
    expect(parsed.ok && parsed.value.proof.length).toBe(63);
  });

  it.each([64, 20_000])("refuses %i hash lines with a failure, rather than overflowing the stack", (count) => {
    expect(parseTlogProof(withHashLines(count))).toEqual({ ok: false, error: "tlog proof must have at most 63 hashes" });
  });

  it("refuses an index line whose keyword is not exactly index", () => {
    expect(parseTlogProof(encode("c2sp.org/tlog-proof@v1\nindexes 0\n\ncheckpoint\n"))).toEqual({
      ok: false,
      error: "tlog proof must have an index line",
    });
  });
});

const logVerifier = (): NoteVerifier => verifierFor(signedProof.logVerifierKey);

const policyOf = (text: string): Policy => {
  const parsed = parsePolicy(text);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  return parsed.value;
};

const X1_AND_X2 = `witness X1 ${W.x1.vkey}\nwitness X2 ${W.x2.vkey}\ngroup X all X1 X2\nquorum X\n`;
const X1_AND_X3 = `witness X1 ${W.x1.vkey}\nwitness X3 ${W.x3.vkey}\ngroup X all X1 X3\nquorum X\n`;

const verify = (overrides: Partial<Parameters<typeof verifyTlogProof>[0]> = {}) =>
  verifyTlogProof({
    proof: signedProof.proof,
    leafHash: signedProof.leafHash,
    origin: "example.com/log",
    logVerifier: logVerifier(),
    ...overrides,
  });

const replaced = (proof: Uint8Array, from: string, to: string): Uint8Array => {
  const text = decode(proof);
  if (!text.includes(from)) {
    throw new Error(`fixture proof does not contain ${from}`);
  }
  return encode(text.replace(from, to));
};

describe("verifying a tlog proof offline", () => {
  it("accepts torchwood's proof for the entry it was made for", async () => {
    const verdict = await verify();
    expect(verdict.kind).toBe("verified");
    expect(verdict.kind === "verified" && verdict.index).toBe(3n);
    expect(verdict.kind === "verified" && verdict.checkpoint.size).toBe(5n);
  });

  it("matches the leaf hash Go computed for the entry", () => {
    expect(leafHash(signedProof.entries[3] ?? new Uint8Array())).toEqual(signedProof.leafHash);
  });

  it("accepts it when the witness policy is met", async () => {
    expect((await verify({ witnessPolicy: policyOf(X1_AND_X2) })).kind).toBe("verified");
  });

  it("is incomplete when the cosignatures do not meet the witness policy", async () => {
    const verdict = await verify({ witnessPolicy: policyOf(X1_AND_X3) });
    expect(verdict).toEqual({
      kind: "incomplete",
      error: "checkpoint does not satisfy the witness policy: cosigned by x1.example/w",
      index: 3n,
      checkpoint: expect.objectContaining({ size: 5n }),
    });
  });

  it.each([
    [
      "another entry",
      { leafHash: leafHash(signedProof.entries[2] ?? new Uint8Array()) },
      "inclusion proof does not lead to the checkpoint: calculated root does not match expected root",
    ],
    ["a leaf hash of the wrong length", { leafHash: new Uint8Array(31) }, "inclusion proof does not lead to the checkpoint: leaf hash must be 32 bytes"],
    ["another origin", { origin: "example.com/other" }, "checkpoint origin example.com/log does not match example.com/other"],
    ["another log key", { logVerifier: verifierFor(PETER_VKEY) }, "note has no verifiable signatures"],
    ["a malformed proof", { proof: encode("c2sp.org/tlog-proof@v1\n") }, "tlog proof must have an index line"],
  ])("fails for %s", async (_, overrides, error) => {
    expect(await verify(overrides)).toEqual({ kind: "failed", error });
  });

  it("fails, not incomplete, when the inclusion proof is wrong and the witnesses are too few", async () => {
    const verdict = await verify({
      leafHash: leafHash(signedProof.entries[2] ?? new Uint8Array()),
      witnessPolicy: policyOf(X1_AND_X3),
    });
    expect(verdict.kind).toBe("failed");
  });

  it("fails for an index the proof was not made for", async () => {
    expect(await verify({ proof: replaced(signedProof.proof, "index 3\n", "index 2\n") })).toEqual({
      kind: "failed",
      error: "inclusion proof does not lead to the checkpoint: calculated root does not match expected root",
    });
  });

  it("fails for an index beyond the checkpoint", async () => {
    expect(await verify({ proof: replaced(signedProof.proof, "index 3\n", "index 5\n") })).toEqual({
      kind: "failed",
      error: "inclusion proof does not lead to the checkpoint: leaf index 5 is beyond tree size 5",
    });
  });

  it("fails for a checkpoint the log did not sign", async () => {
    const tampered = replaced(signedProof.proof, "example.com/log\n5\n", "example.com/log\n6\n");
    expect(await verify({ proof: tampered })).toEqual({
      kind: "failed",
      error: `invalid signature for key ${signedProof.logVerifierKey.split("+").slice(0, 2).join("+")}`,
    });
  });
});
