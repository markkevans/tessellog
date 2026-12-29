import {
  parseSignerKey,
  parseVerifierKey,
  type NoteSigner,
  type NoteVerifier,
} from "@tessellog/core";

export const LOG_SKEY =
  "PRIVATE+KEY+PeterNeumann+c74f20a3+AYEKFALVFGyNhPJEMzD1QIDr+Y7hfZx09iUvxdXHKDFz";
export const LOG_VKEY =
  "PeterNeumann+c74f20a3+ARpc2QcUPDhMQegwxbzhKqiBfsVkmqq/LDE4izWy10TW";
export const LOG_KEY_NAME = "PeterNeumann";

export const signerFor = (skey: string): NoteSigner => {
  const parsed = parseSignerKey(skey);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  return parsed.value;
};

export const verifierFor = (vkey: string): NoteVerifier => {
  const parsed = parseVerifierKey(vkey);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  return parsed.value;
};

export const logSigner = (): NoteSigner => signerFor(LOG_SKEY);

export const logVerifier = (): NoteVerifier => verifierFor(LOG_VKEY);
