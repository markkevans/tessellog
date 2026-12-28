import { describe, expect, it } from "vitest";
import {
  decodeBase64,
  encodeBase64,
  generateCosignerKey,
  generateNoteKey,
  openNote,
  parseCosignerKey,
  parseCosignerVerifierKey,
  parseSubtreeCosignerKey,
  parsePolicy,
  policySatisfied,
  signNote,
  type NoteVerifier,
} from "../src/index.js";
import { mldsaVectors } from "./fixtures/mldsa-vectors.js";

const [A, B] = mldsaVectors.cosigners;
const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

const verifierOf = (vkey: string): NoteVerifier => {
  const parsed = parseCosignerVerifierKey(vkey);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
};

const signatureLine = (note: string): string => note.slice(note.lastIndexOf("\n\n") + 2);

const opened = (note: string, vkey: string = A.verifierKey) =>
  openNote({ message: encode(note), verifiers: [verifierOf(vkey)] });

describe("ML-DSA-44 cosigner keys (C2SP tlog-checkpoint)", () => {
  it.each([A, B])("derives Go's signer and verifier keys from $name's seed", ({ name, seed, signerKey, verifierKey }) => {
    expect(generateCosignerKey({ name, algorithm: "ml-dsa-44", seed })).toEqual({ ok: true, value: { signerKey, verifierKey } });
  });

  it("reads the key ID Go computed from the verifier key", () => {
    const verifier = verifierOf(A.verifierKey);
    expect(verifier.name).toBe("witness.example/mldsa-a");
    expect(verifier.keyId).toBe(0xe692a971);
  });

  it("gives a fresh key pair each time without a seed", () => {
    const first = generateCosignerKey({ name: "w", algorithm: "ml-dsa-44" });
    const second = generateCosignerKey({ name: "w", algorithm: "ml-dsa-44" });
    expect(first.ok && second.ok && first.value.verifierKey !== second.value.verifierKey).toBe(true);
  });

  it("makes Ed25519 cosigner key pairs too, whose signer key is the ordinary note key for the seed", async () => {
    const seed = new Uint8Array(32).fill(5);
    const keys = generateCosignerKey({ name: "w", algorithm: "ed25519", seed });
    const noteKeys = generateNoteKey({ name: "w", seed });
    if (!keys.ok || !noteKeys.ok) throw new Error("keys were not generated");
    expect(keys.value.signerKey).toBe(noteKeys.value.signerKey);
    expect(decodeBase64(keys.value.verifierKey.split("+")[2] ?? "")?.[0]).toBe(0x04);
    const cosigner = parseCosignerKey(keys.value.signerKey);
    const note = await signNote({ text: mldsaVectors.checkpoint, signers: cosigner.ok ? [cosigner.value] : [] });
    expect((await opened(note.ok ? note.value : "", keys.value.verifierKey)).ok).toBe(true);
  });

  const withMaterial = (vkey: string, material: Uint8Array): string => `${vkey.split("+").slice(0, 2).join("+")}+${encodeBase64(material)}`;
  const publicKeyOf = (vkey: string): Uint8Array => decodeBase64(vkey.split("+")[2] ?? "") ?? new Uint8Array();

  it.each([
    [
      "a public key of the wrong length",
      () => withMaterial(A.verifierKey, publicKeyOf(A.verifierKey).slice(0, 100)),
      "wrong key length for witness.example/mldsa-a",
    ],
    [
      "a key ID that does not match",
      () => A.verifierKey.replace("+e692a971+", "+e692a972+"),
      "key ID does not match key for witness.example/mldsa-a",
    ],
    [
      "an unknown key type",
      () => withMaterial(A.verifierKey, Uint8Array.of(0x07, ...publicKeyOf(A.verifierKey).slice(1))),
      "witness.example/mldsa-a is not an Ed25519 (0x04) or ML-DSA-44 (0x06) cosignature key",
    ],
  ])("refuses a verifier key with %s", (_, vkey, error) => {
    expect(parseCosignerVerifierKey(vkey())).toEqual({ ok: false, error });
  });

  it.each([
    ["a seed of the wrong length", () => A.signerKey.replace(/\+[^+]+$/, `+${encodeBase64(Uint8Array.of(0x06, 1, 2, 3))}`), "wrong key length for witness.example/mldsa-a"],
    ["a key ID that does not match", () => A.signerKey.replace("+e692a971+", "+e692a972+"), "key ID does not match key for witness.example/mldsa-a"],
  ])("refuses a signer key with %s", (_, skey, error) => {
    expect(parseCosignerKey(skey())).toEqual({ ok: false, error });
  });

  it.each(["ed25519", "ml-dsa-44"] as const)("refuses to make a %s key with a name that is not a key name", (algorithm) => {
    expect(generateCosignerKey({ name: "a witness", algorithm })).toEqual({
      ok: false,
      error: 'invalid key name "a witness"',
    });
  });

  it.each(["ed25519", "ml-dsa-44"] as const)("refuses to make a %s key from a seed of the wrong length", (algorithm) => {
    expect(generateCosignerKey({ name: "w", algorithm, seed: new Uint8Array(31) })).toEqual({
      ok: false,
      error: "seed must be 32 bytes",
    });
  });
});

describe("verifying ML-DSA-44 checkpoint cosignatures", () => {
  it("verifies Go's cosignature on a checkpoint", async () => {
    const note = await opened(mldsaVectors.cosignedNote);
    expect(note.ok && note.value.verifiedSignatures.map(({ name }) => name)).toEqual(["witness.example/mldsa-a"]);
  });

  it("does not cover extension lines, as the spec says", async () => {
    expect((await opened(mldsaVectors.cosignedNoteWithExtension)).ok).toBe(true);
    const moved = `${mldsaVectors.checkpoint}\n${signatureLine(mldsaVectors.cosignedNoteWithExtension)}`;
    expect((await opened(moved)).ok).toBe(true);
  });

  it("refuses Go's cosignature on a checkpoint of another size", async () => {
    expect(await opened(mldsaVectors.cosignedNote.replace("\n5\n", "\n6\n"))).toEqual({
      ok: false,
      error: "invalid signature for key witness.example/mldsa-a+e692a971",
    });
  });

  it("refuses Go's cosignature under the other cosigner's name", async () => {
    const renamed = `${mldsaVectors.checkpoint}\n${signatureLine(mldsaVectors.cosignedNote).replace("mldsa-a", "mldsa-b")}`;
    const forged = renamed.replace(/ (\S+)\n$/, (_, signature: string) => {
      const bytes = decodeBase64(signature) ?? new Uint8Array();
      return ` ${encodeBase64(Uint8Array.of(0x42, 0xf3, 0xf6, 0xc2, ...bytes.slice(4)))}\n`;
    });
    expect(await opened(forged, B.verifierKey)).toEqual({
      ok: false,
      error: "invalid signature for key witness.example/mldsa-b+42f3f6c2",
    });
  });

  it.each([
    ["a signature of the wrong length", (note: string) => note.replace(/ (\S+)\n$/, (_, signature: string) => ` ${encodeBase64((decodeBase64(signature) ?? new Uint8Array()).slice(0, 100))}\n`)],
    ["a note that is not a checkpoint", (note: string) => `not a checkpoint\n\n${signatureLine(note)}`],
  ])("returns invalid, not an exception, for %s", async (_, change) => {
    expect(await opened(change(mldsaVectors.cosignedNote))).toEqual({
      ok: false,
      error: "invalid signature for key witness.example/mldsa-a+e692a971",
    });
  });
});

describe("names and origins longer than the 255 bytes CosignedSubtree allows", () => {
  const LONG = "w".repeat(256);
  const longKeys = () => {
    const keys = generateCosignerKey({ name: LONG, algorithm: "ml-dsa-44", seed: new Uint8Array(32).fill(9) });
    if (!keys.ok) throw new Error(keys.error);
    return keys.value;
  };

  it("cosigns and verifies under a name of exactly 255 bytes", async () => {
    const keys = generateCosignerKey({ name: "w".repeat(255), algorithm: "ml-dsa-44", seed: new Uint8Array(32).fill(8) });
    if (!keys.ok) throw new Error(keys.error);
    const signer = parseCosignerKey(keys.value.signerKey);
    const note = await signNote({ text: mldsaVectors.checkpoint, signers: signer.ok ? [signer.value] : [] });
    expect((await opened(note.ok ? note.value : "", keys.value.verifierKey)).ok).toBe(true);
  });

  it("refuses to cosign under a longer cosigner name", async () => {
    const signer = parseCosignerKey(longKeys().signerKey);
    expect(signer.ok).toBe(true);
    await expect(signNote({ text: mldsaVectors.checkpoint, signers: signer.ok ? [signer.value] : [] })).rejects.toEqual(
      new RangeError(`the cosigner name ${LONG} is over 255 bytes`),
    );
  });

  it("names the cosigner, not the log, when refusing to cosign a subtree under a longer name", async () => {
    const signer = parseSubtreeCosignerKey(longKeys().signerKey);
    expect(signer.ok).toBe(true);
    await expect(
      signer.ok ? signer.value.signSubtree({ origin: "example.com/log", start: 0n, end: 1n, hash: new Uint8Array(32) }) : Promise.resolve(),
    ).rejects.toEqual(new RangeError(`the cosigner name ${LONG} is over 255 bytes`));
  });

  it("does not verify under a longer cosigner name", async () => {
    const signature = signatureLine(mldsaVectors.cosignedNote).replace("witness.example/mldsa-a", LONG);
    const verifier = verifierOf(longKeys().verifierKey);
    const forged = signature.replace(/ (\S+)\n$/, (_, encoded: string) => {
      const bytes = decodeBase64(encoded) ?? new Uint8Array();
      const keyId = new Uint8Array(4);
      new DataView(keyId.buffer).setUint32(0, verifier.keyId);
      return ` ${encodeBase64(Uint8Array.of(...keyId, ...bytes.slice(4)))}\n`;
    });
    expect(await openNote({ message: encode(`${mldsaVectors.checkpoint}\n${forged}`), verifiers: [verifier] })).toEqual({
      ok: false,
      error: `invalid signature for key ${LONG}+${verifier.keyId.toString(16).padStart(8, "0")}`,
    });
  });

  it("does not verify a checkpoint with a longer origin", async () => {
    const longOrigin = mldsaVectors.cosignedNote.replace("example.com/log", `example.com/${"l".repeat(250)}`);
    expect(await opened(longOrigin)).toEqual({
      ok: false,
      error: "invalid signature for key witness.example/mldsa-a+e692a971",
    });
  });
});

describe("signing with an ML-DSA-44 cosigner", () => {
  const cosigner = () => {
    const parsed = parseCosignerKey(A.signerKey, { clock: () => 1_700_000_000 });
    if (!parsed.ok) throw new Error(parsed.error);
    return parsed.value;
  };

  it("cosigns a checkpoint so that Go's verifier key accepts it, with the timestamp first", async () => {
    const note = await signNote({ text: mldsaVectors.checkpoint, signers: [cosigner()] });
    expect(note.ok).toBe(true);
    const text = note.ok ? note.value : "";
    expect((await opened(text)).ok).toBe(true);
    const signature = decodeBase64(signatureLine(text).trim().split(" ")[2] ?? "") ?? new Uint8Array();
    expect(signature.length).toBe(4 + 8 + 2420);
    expect(new DataView(signature.buffer, signature.byteOffset + 4).getBigUint64(0)).toBe(1_700_000_000n);
  });

  it("refuses to sign text that is not a checkpoint", async () => {
    await expect(signNote({ text: "hello\n", signers: [cosigner()] })).rejects.toThrow(
      new RangeError("ML-DSA-44 cosigners can only sign checkpoints"),
    );
  });

  it("counts towards a tlog-policy quorum", async () => {
    const policy = parsePolicy(`witness A ${A.verifierKey}\nwitness B ${B.verifierKey}\nquorum A\n`);
    const note = await opened(mldsaVectors.cosignedNote);
    expect(policy.ok && note.ok && policySatisfied(policy.value, note.value.verifiedSignatures)).toBe(true);
  });
});
