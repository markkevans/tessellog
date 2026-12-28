import { noteText, openNote, type NoteVerifier } from "@tessellog/core";

type NoteSignature = { readonly name: string; readonly base64: string };

export const signatureLines = (signatures: readonly NoteSignature[]): string =>
  signatures.map(({ name, base64 }) => `— ${name} ${base64}\n`).join("");

export const verifiedCosignatureLines = async (verifier: NoteVerifier, checkpoint: string, lines: string): Promise<string | undefined> => {
  const opened = await openNote({ message: new TextEncoder().encode(`${noteText(checkpoint)}\n${lines}`), verifiers: [verifier] });
  return opened.ok ? signatureLines(opened.value.verifiedSignatures) : undefined;
};
