import { parseSignerKey, parseVerifierKey, type NoteSigner, type NoteVerifier } from "./note-keys.js";
import type { Result } from "./result.js";

const required = <T>(parsed: Result<T>, kind: string): T => {
  if (!parsed.ok) {
    throw new RangeError(`invalid ${kind}: ${parsed.error}`);
  }
  return parsed.value;
};

export const signerFromKey = (skey: string): NoteSigner => required(parseSignerKey(skey.trim()), "signer key");

export const verifierFromKey = (vkey: string): NoteVerifier =>
  required(parseVerifierKey(vkey.trim()), "verifier key");
