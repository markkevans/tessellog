import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { concatBytes } from "@noble/hashes/utils.js";
import { encodeBase64 } from "./base64.js";
import { parseCheckpoint, type Checkpoint } from "./checkpoint.js";
import type { NoteKeyPair } from "./key-generation.js";
import { keyLabel } from "./note-format.js";
import {
  checkKeyId,
  computeKeyId,
  SIGNER_KEY_PREFIX,
  type KeyFields,
  type NoteSigner,
  type NoteVerifier,
} from "./note-keys.js";
import { failure, success, type Result } from "./result.js";

export const ALGORITHM_MLDSA44 = 0x06;
const PUBLIC_KEY_BYTES = 1312;
const SIGNATURE_BYTES = 2420;
const SEED_BYTES = 32;
const TIMESTAMP_BYTES = 8;
const MAX_FIELD_BYTES = 255;
const LABEL = new TextEncoder().encode("subtree/v1\n\0");

const uint64 = (value: bigint): Uint8Array => {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, value);
  return bytes;
};

const shortField = (text: string): Uint8Array | undefined => {
  const bytes = new TextEncoder().encode(text);
  return bytes.length > MAX_FIELD_BYTES ? undefined : concatBytes(Uint8Array.of(bytes.length), bytes);
};

const checkpointOf = (message: Uint8Array): Checkpoint | undefined => {
  const parsed = parseCheckpoint(new TextDecoder().decode(message));
  return parsed.ok ? parsed.value : undefined;
};

const cosignedSubtree = (name: string, timestamp: bigint, checkpoint: Checkpoint): Uint8Array | undefined => {
  const cosigner = shortField(name);
  const origin = shortField(checkpoint.origin);
  return cosigner === undefined || origin === undefined
    ? undefined
    : concatBytes(LABEL, cosigner, uint64(timestamp), origin, uint64(0n), uint64(checkpoint.size), checkpoint.rootHash);
};

const mldsaKey = (publicKey: Uint8Array): Uint8Array => concatBytes(Uint8Array.of(ALGORITHM_MLDSA44), publicKey);

export const mldsaVerifier = (fields: KeyFields): Result<NoteVerifier> => {
  const { name, keyId, keyMaterial } = fields;
  if (keyMaterial.length !== PUBLIC_KEY_BYTES + 1) {
    return failure(`wrong key length for ${name}`);
  }
  const publicKey = keyMaterial.slice(1);
  return checkKeyId(fields, keyMaterial, () => ({
    name,
    keyId,
    verify: async (message: Uint8Array, signature: Uint8Array) => {
      const checkpoint = checkpointOf(message);
      if (checkpoint === undefined || signature.length !== TIMESTAMP_BYTES + SIGNATURE_BYTES) {
        return false;
      }
      const timestamp = new DataView(signature.buffer, signature.byteOffset).getBigUint64(0);
      const signed = cosignedSubtree(name, timestamp, checkpoint);
      return signed !== undefined && ml_dsa44.verify(signature.slice(TIMESTAMP_BYTES), signed, publicKey);
    },
  }));
};

export const mldsaSigner = (fields: KeyFields, clock: () => number): Result<NoteSigner> => {
  const { name, keyId, keyMaterial } = fields;
  if (keyMaterial.length !== SEED_BYTES + 1) {
    return failure(`wrong key length for ${name}`);
  }
  const { publicKey, secretKey } = ml_dsa44.keygen(keyMaterial.slice(1));
  return checkKeyId(fields, mldsaKey(publicKey), () => ({
    name,
    keyId,
    sign: async (message: Uint8Array) => {
      const timestamp = BigInt(clock());
      const checkpoint = checkpointOf(message);
      const signed = checkpoint === undefined ? undefined : cosignedSubtree(name, timestamp, checkpoint);
      if (signed === undefined) {
        throw new RangeError("ML-DSA-44 cosigners can only sign checkpoints");
      }
      return concatBytes(uint64(timestamp), ml_dsa44.sign(signed, secretKey));
    },
  }));
};

export const mldsaKeyPair = (name: string, seed: Uint8Array): NoteKeyPair => {
  const key = mldsaKey(ml_dsa44.keygen(seed).publicKey);
  const label = keyLabel({ name, keyId: computeKeyId(name, key) });
  return {
    signerKey: `${SIGNER_KEY_PREFIX}${label}+${encodeBase64(concatBytes(Uint8Array.of(ALGORITHM_MLDSA44), seed))}`,
    verifierKey: `${label}+${encodeBase64(key)}`,
  };
};
