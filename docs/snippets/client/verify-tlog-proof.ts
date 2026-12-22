import { leafHash, verifyTlogProof, type NoteVerifier, type Policy } from "@tessellog/core";

export const checkProof = async (
  proof: Uint8Array,
  entry: Uint8Array,
  logVerifier: NoteVerifier,
  witnessPolicy: Policy,
): Promise<void> => {
  const verdict = await verifyTlogProof({
    proof,
    leafHash: leafHash(entry),
    origin: logVerifier.name,
    logVerifier,
    witnessPolicy,
  });
  if (verdict.kind !== "verified") throw new Error(`${verdict.kind}: ${verdict.error}`);
  console.log(`entry ${verdict.index} is in the log, and its witnesses agree`);
};
