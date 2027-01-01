import {
  encodeBundle,
  formatCheckpoint,
  generateCosignerKey,
  generateNoteKey,
  parseCosignerKey,
  parseCosignerVerifierKey,
  parseSignerKey,
  parseVerifierKey,
  signNote,
  type NoteSigner,
  type NoteVerifier,
  type Result,
} from "@tessellog/core";
import { formatTlogProof } from "@tessellog/core/experimental";

export const ORIGIN = "fuzz.example/log";

const valueOf = <T>(result: Result<T>): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

const logKeys = valueOf(generateNoteKey({ name: ORIGIN, seed: new Uint8Array(32).fill(1) }));
const witnessKeys = valueOf(generateCosignerKey({ name: "fuzz.example/witness", algorithm: "ed25519", seed: new Uint8Array(32).fill(2) }));

export const LOG_VERIFIER_KEY = logKeys.verifierKey;
export const WITNESS_VERIFIER_KEY = witnessKeys.verifierKey;
export const logSigner: NoteSigner = valueOf(parseSignerKey(logKeys.signerKey));
export const logVerifier: NoteVerifier = valueOf(parseVerifierKey(logKeys.verifierKey));
export const witnessCosigner: NoteSigner = valueOf(parseCosignerKey(witnessKeys.signerKey));
export const witnessVerifier: NoteVerifier = valueOf(parseCosignerVerifierKey(witnessKeys.verifierKey));

export const CHECKPOINT_TEXT = formatCheckpoint({ origin: ORIGIN, size: 5n, rootHash: new Uint8Array(32).fill(7), extensions: [] });

export const signedCheckpoint = async (): Promise<string> => valueOf(await signNote({ text: CHECKPOINT_TEXT, signers: [logSigner] }));

export const tlogProof = async (): Promise<Uint8Array> =>
  formatTlogProof({
    index: 3n,
    proof: [new Uint8Array(32).fill(1), new Uint8Array(32).fill(2)],
    checkpoint: new TextEncoder().encode(await signedCheckpoint()),
  });

export const bundle = (): Uint8Array => encodeBundle([new TextEncoder().encode("a"), new TextEncoder().encode("bb"), new Uint8Array()]);

export const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((byte, i) => byte === b[i]);

export const fail = (message: string): never => {
  throw new Error(message);
};
