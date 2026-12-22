import { generateCosignerKey, openNote, parseCosignerKey, parseCosignerVerifierKey, signNote } from "@tessellog/core";

const keys = generateCosignerKey({ name: "witness.example.com", algorithm: "ml-dsa-44" });
if (!keys.ok) throw new Error(keys.error);

const cosigner = parseCosignerKey(keys.value.signerKey);
const verifier = parseCosignerVerifierKey(keys.value.verifierKey);
if (!cosigner.ok || !verifier.ok) throw new Error("witness keys did not parse");

const checkpoint = "example.com/my-log\n0\n47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=\n";
const cosigned = await signNote({ text: checkpoint, signers: [cosigner.value] });
if (!cosigned.ok) throw new Error(cosigned.error);

const opened = await openNote({ message: new TextEncoder().encode(cosigned.value), verifiers: [verifier.value] });
if (!opened.ok) throw new Error(opened.error);
console.log(`cosigned by ${opened.value.verifiedSignatures.map(({ name }) => name).join(", ")}`);
