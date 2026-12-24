import { ed25519 } from "@noble/curves/ed25519.js";
import { concatBytes } from "@noble/hashes/utils.js";
import { encodeBase64 } from "./base64.js";
import { keyLabel } from "./note-format.js";
import { ALGORITHM_ED25519, computeKeyId, ed25519PublicKey, isValidKeyName } from "./note-keys.js";
import { failure, success, type Result } from "./result.js";

const SEED_BYTES = 32;
const PUBLIC_KEY_BYTES = 32;

export type NoteKeyPair = {
  readonly signerKey: string;
  readonly verifierKey: string;
};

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
    return failure("seed must be 32 bytes");
  }
  const publicKey = ed25519PublicKey(ed25519.getPublicKey(seed));
  const label = keyLabel({ name, keyId: computeKeyId(name, publicKey) });
  return success({
    signerKey: `PRIVATE+KEY+${label}+${encodeBase64(concatBytes(Uint8Array.of(ALGORITHM_ED25519), seed))}`,
    verifierKey: `${label}+${encodeBase64(publicKey)}`,
  });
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
