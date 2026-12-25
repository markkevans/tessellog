import { ed25519 } from "@noble/curves/ed25519.js";
import { concatBytes } from "@noble/hashes/utils.js";
import { encodeBase64 } from "./base64.js";
import { keyLabel } from "./note-format.js";
import { ALGORITHM_ED25519, computeKeyId, ed25519PublicKey, isValidKeyName, SIGNER_KEY_PREFIX } from "./note-keys.js";
import { failure, success, type Result } from "./result.js";

export const SEED_BYTES = 32;
const PUBLIC_KEY_BYTES = 32;

export type NoteKeyPair = {
  readonly signerKey: string;
  readonly verifierKey: string;
};

export const encodeKeyPair = ({
  name,
  algorithm,
  seed,
  signerKeyMaterial,
  verifierKeyMaterial,
}: {
  readonly name: string;
  readonly algorithm: number;
  readonly seed: Uint8Array;
  readonly signerKeyMaterial: Uint8Array;
  readonly verifierKeyMaterial: Uint8Array;
}): NoteKeyPair => ({
  signerKey: `${SIGNER_KEY_PREFIX}${keyLabel({ name, keyId: computeKeyId(name, signerKeyMaterial) })}+${encodeBase64(
    concatBytes(Uint8Array.of(algorithm), seed),
  )}`,
  verifierKey: `${keyLabel({ name, keyId: computeKeyId(name, verifierKeyMaterial) })}+${encodeBase64(verifierKeyMaterial)}`,
});

export const generateNoteKey = ({
  name,
  seed = ed25519.utils.randomSecretKey(),
}: {
  readonly name: string;
  readonly seed?: Uint8Array;
}): Result<NoteKeyPair> => {
  if (!isValidKeyName(name)) {
    return failure(`invalid key name ${JSON.stringify(name)}`);
  }
  if (seed.length !== SEED_BYTES) {
    return failure(`seed must be ${SEED_BYTES} bytes`);
  }
  const publicKey = ed25519PublicKey(ed25519.getPublicKey(seed));
  return success(
    encodeKeyPair({ name, algorithm: ALGORITHM_ED25519, seed, signerKeyMaterial: publicKey, verifierKeyMaterial: publicKey }),
  );
};

export const ed25519VerifierKey = ({
  name,
  publicKey,
}: {
  readonly name: string;
  readonly publicKey: Uint8Array;
}): Result<string> => {
  if (!isValidKeyName(name)) {
    return failure(`invalid key name ${JSON.stringify(name)}`);
  }
  if (publicKey.length !== PUBLIC_KEY_BYTES) {
    return failure(`an Ed25519 public key is ${PUBLIC_KEY_BYTES} bytes, got ${publicKey.length}`);
  }
  const keyMaterial = ed25519PublicKey(publicKey);
  return success(`${keyLabel({ name, keyId: computeKeyId(name, keyMaterial) })}+${encodeBase64(keyMaterial)}`);
};
