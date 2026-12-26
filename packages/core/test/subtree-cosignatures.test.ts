import { describe, expect, it } from "vitest";
import {
  generateCosignerKey,
  openNote,
  parseCosignerKey,
  parseCosignerVerifierKey,
  parseSubtreeCosignerKey,
  parseSubtreeVerifierKey,
  signNote,
  type CosignedSubtree,
  type SubtreeCosigner,
  type SubtreeVerifier,
} from "../src/index.js";
import { mldsaSubtreeVectors, mldsaVectors } from "./fixtures/mldsa-vectors.js";

const [goCase, goFromZero, goFull] = mldsaSubtreeVectors.subtrees;

const goVerifier = (): SubtreeVerifier => {
  const parsed = parseSubtreeVerifierKey(mldsaSubtreeVectors.verifierKey);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  return parsed.value;
};

const goCosigner = (): SubtreeCosigner => {
  const parsed = parseSubtreeCosignerKey(mldsaVectors.cosigners[0].signerKey);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  return parsed.value;
};

const subtreeOf = ({ origin, start, end, hash }: typeof goCase): CosignedSubtree => ({ origin, start, end, hash });

const ed25519Keys = () => {
  const generated = generateCosignerKey({ name: "witness.example/ed", algorithm: "ed25519" });
  if (!generated.ok) {
    throw new Error(generated.error);
  }
  return generated.value;
};

describe("ML-DSA-44 subtree cosignatures (c2sp.org/tlog-cosignature)", () => {
  it.each([goCase, goFromZero, goFull])("verifies Go's subtree cosignature over [$start, $end)", async (vector) => {
    expect(await goVerifier().verifySubtree(subtreeOf(vector), vector.signature)).toBe(true);
  });

  it.each([
    ["another start", { start: 0n }],
    ["another end", { end: 14n }],
    ["another hash", { hash: goFromZero.hash }],
    ["another log", { origin: "example.com/other" }],
  ] as const)("refuses Go's subtree cosignature for %s", async (_name, change) => {
    expect(await goVerifier().verifySubtree({ ...subtreeOf(goCase), ...change }, goCase.signature)).toBe(false);
  });

  it("refuses a truncated signature", async () => {
    expect(await goVerifier().verifySubtree(subtreeOf(goCase), goCase.signature.slice(1))).toBe(false);
  });

  it.each([
    ["an invalid subtree", { start: 2n, end: 6n }],
    ["a short hash", { hash: goCase.hash.slice(1) }],
    ["an empty log name", { origin: "" }],
    ["a log name over 255 bytes", { origin: "x".repeat(256) }],
  ] as const)("refuses to verify %s rather than throwing", async (_name, change) => {
    expect(await goVerifier().verifySubtree({ ...subtreeOf(goCase), ...change }, goCase.signature)).toBe(false);
  });

  it("makes subtree cosignatures that verify, with the cosigner's key ID", async () => {
    const cosigner = goCosigner();
    const signature = await cosigner.signSubtree(subtreeOf(goCase));
    expect(signature).toHaveLength(2420);
    expect(cosigner.keyId).toBe(goVerifier().keyId);
    expect(await goVerifier().verifySubtree(subtreeOf(goCase), signature)).toBe(true);
  });

  it("still cosigns checkpoints", async () => {
    const signed = await signNote({ text: mldsaVectors.checkpoint, signers: [goCosigner()] });
    if (!signed.ok) {
      throw new Error(signed.error);
    }
    const verifier = parseCosignerVerifierKey(mldsaSubtreeVectors.verifierKey);
    if (!verifier.ok) {
      throw new Error(verifier.error);
    }
    expect((await openNote({ message: new TextEncoder().encode(signed.value), verifiers: [verifier.value] })).ok).toBe(true);
  });

  it.each([
    ["an invalid subtree", { start: 2n, end: 6n }, "[2, 6) is not a valid subtree"],
    ["a short hash", { hash: goCase.hash.slice(1) }, "a subtree hash must be 32 bytes"],
    ["an empty log name", { origin: "" }, "a log name must be 1 to 255 bytes"],
  ] as const)("refuses to sign %s", async (_name, change, message) => {
    await expect(goCosigner().signSubtree({ ...subtreeOf(goCase), ...change })).rejects.toThrow(new RangeError(message));
  });

  it("carries a verifier for its own subtree cosignatures and checkpoint cosignatures", async () => {
    const cosigner = goCosigner();
    const signature = await cosigner.signSubtree(subtreeOf(goCase));
    expect(cosigner.verifier.keyId).toBe(cosigner.keyId);
    expect(await cosigner.verifier.verifySubtree(subtreeOf(goCase), signature)).toBe(true);
    const signed = await signNote({ text: mldsaVectors.checkpoint, signers: [cosigner] });
    if (!signed.ok) {
      throw new Error(signed.error);
    }
    expect((await openNote({ message: new TextEncoder().encode(signed.value), verifiers: [cosigner.verifier] })).ok).toBe(true);
  });

  it("gives ML-DSA-44 cosigners from parseCosignerKey subtree signing, and Ed25519 ones none", async () => {
    const mldsa = parseCosignerKey(mldsaVectors.cosigners[0].signerKey);
    const ed25519 = parseCosignerKey(ed25519Keys().signerKey);
    if (!mldsa.ok || !ed25519.ok) {
      throw new Error("the keys should parse");
    }
    const signature = await mldsa.value.signSubtree?.(subtreeOf(goCase));
    expect(signature === undefined ? false : await goVerifier().verifySubtree(subtreeOf(goCase), signature)).toBe(true);
    expect(ed25519.value.signSubtree).toBeUndefined();
  });

  it("refuses Ed25519 keys, which can't sign subtrees", () => {
    const keys = ed25519Keys();
    expect(parseSubtreeCosignerKey(keys.signerKey)).toEqual({ ok: false, error: "only ML-DSA-44 keys can sign subtrees" });
    expect(parseSubtreeVerifierKey(keys.verifierKey)).toEqual({ ok: false, error: "only ML-DSA-44 keys can sign subtrees" });
  });

  it.each(["nonsense", "PRIVATE+KEY+nonsense", "PRIVATE+KEY+witness.example/x+00000000+AQ=="])("passes on what is wrong with the malformed signer key %s", (key) => {
    expect(parseSubtreeCosignerKey(key)).toEqual(parseCosignerKey(key));
  });

  it.each(["nonsense", "witness.example/x+00000000+BA=="])("passes on what is wrong with the malformed verifier key %s", (key) => {
    expect(parseSubtreeVerifierKey(key)).toEqual(parseCosignerVerifierKey(key));
  });
});
