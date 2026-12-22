import {
  formatCheckpoint,
  generateCosignerKey,
  generateNoteKey,
  leafHash,
  openCheckpoint,
  parseCosignerKey,
  parseCosignerVerifierKey,
  parseSignerKey,
  parseVerifierKey,
  rootHash,
  signNote,
} from "@tessellog/core";

const valueOf = <T>(result: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

const logKeys = valueOf(generateNoteKey({ name: "example.com/my-log" }));
const witnessKeys = valueOf(generateCosignerKey({ name: "witness.example.com", algorithm: "ml-dsa-44" }));

const leaves = ["a", "b", "c"].map((text) => leafHash(new TextEncoder().encode(text)));
const body = formatCheckpoint({ origin: "example.com/my-log", size: 3n, rootHash: rootHash(leaves), extensions: [] });

const signed = valueOf(await signNote({ text: body, signers: [valueOf(parseSignerKey(logKeys.signerKey))] }));
const cosignature = valueOf(await signNote({ text: body, signers: [valueOf(parseCosignerKey(witnessKeys.signerKey))] }));
const witnessed = `${signed}${cosignature.slice(body.length + 1)}`;

const opened = valueOf(
  await openCheckpoint({
    message: new TextEncoder().encode(witnessed),
    origin: "example.com/my-log",
    logVerifier: valueOf(parseVerifierKey(logKeys.verifierKey)),
    otherVerifiers: [valueOf(parseCosignerVerifierKey(witnessKeys.verifierKey))],
  }),
);
console.log(`size ${opened.checkpoint.size}, signed by ${opened.note.verifiedSignatures.map(({ name }) => name).join(" and ")}`);
