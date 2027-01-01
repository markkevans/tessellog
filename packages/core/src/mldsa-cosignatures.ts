import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { concatBytes } from "@noble/hashes/utils.js";
import { parseCheckpoint, type Checkpoint } from "./checkpoint.js";
import { encodeKeyPair, SEED_BYTES, type NoteKeyPair } from "./key-generation.js";
import {
  checkKeyId,
  type KeyFields,
  type NoteSigner,
  type NoteVerifier,
} from "./note-keys.js";
import { failure, success, type Result } from "./result.js";
import { HASH_BYTES } from "./merkle.js";
import { isValidSubtree } from "./subtrees.js";
import { decodeUint64, encodeUint64, UINT64_BYTES } from "./uint64.js";

export const ALGORITHM_MLDSA44 = 0x06;
const PUBLIC_KEY_BYTES = 1312;
const SIGNATURE_BYTES = 2420;
const MAX_FIELD_BYTES = 255;
const LABEL = new TextEncoder().encode("subtree/v1\n\0");

const shortField = (text: string): Uint8Array | undefined => {
  const bytes = new TextEncoder().encode(text);
  return bytes.length > MAX_FIELD_BYTES ? undefined : concatBytes(Uint8Array.of(bytes.length), bytes);
};

const checkpointOf = (message: Uint8Array): Checkpoint | undefined => {
  const parsed = parseCheckpoint(new TextDecoder().decode(message));
  return parsed.ok ? parsed.value : undefined;
};

export type CosignedSubtree = {
  readonly origin: string;
  readonly start: bigint;
  readonly end: bigint;
  readonly hash: Uint8Array;
};

export type SubtreeCosigner = NoteSigner & {
  readonly signSubtree: (subtree: CosignedSubtree) => Promise<Uint8Array>;
  readonly verifier: SubtreeVerifier;
};

export type SubtreeVerifier = NoteVerifier & {
  readonly verifySubtree: (subtree: CosignedSubtree, signature: Uint8Array) => Promise<boolean>;
};

const encodeCosignedSubtree = (name: string, timestamp: bigint, { origin, start, end, hash }: CosignedSubtree): Result<Uint8Array> => {
  if (!isValidSubtree({ start, end })) {
    return failure(`[${start}, ${end}) is not a valid subtree`);
  }
  if (hash.length !== HASH_BYTES) {
    return failure(`a subtree hash must be ${HASH_BYTES} bytes`);
  }
  const cosigner = shortField(name);
  if (cosigner === undefined) {
    return failure(`the cosigner name ${name} is over ${MAX_FIELD_BYTES} bytes`);
  }
  const log = origin === "" ? undefined : shortField(origin);
  return log === undefined
    ? failure("a log name must be 1 to 255 bytes")
    : success(concatBytes(LABEL, cosigner, encodeUint64(timestamp), log, encodeUint64(start), encodeUint64(end), hash));
};

const cosignedSubtree = (name: string, timestamp: bigint, checkpoint: Checkpoint): Result<Uint8Array> =>
  encodeCosignedSubtree(name, timestamp, { origin: checkpoint.origin, start: 0n, end: checkpoint.size, hash: checkpoint.rootHash });

const mldsaKey = (publicKey: Uint8Array): Uint8Array => concatBytes(Uint8Array.of(ALGORITHM_MLDSA44), publicKey);

const verifierFor = (name: string, keyId: number, publicKey: Uint8Array): SubtreeVerifier => ({
  name,
  keyId,
  verify: async (message: Uint8Array, signature: Uint8Array) => {
    const checkpoint = checkpointOf(message);
    if (checkpoint === undefined || signature.length !== UINT64_BYTES + SIGNATURE_BYTES) {
      return false;
    }
    const timestamp = decodeUint64(signature);
    const signed = cosignedSubtree(name, timestamp, checkpoint);
    return signed.ok && ml_dsa44.verify(signature.slice(UINT64_BYTES), signed.value, publicKey);
  },
  verifySubtree: async (subtree: CosignedSubtree, signature: Uint8Array) => {
    const encoded = encodeCosignedSubtree(name, 0n, subtree);
    return encoded.ok && signature.length === SIGNATURE_BYTES && ml_dsa44.verify(signature, encoded.value, publicKey);
  },
});

export const mldsaVerifier = (fields: KeyFields): Result<SubtreeVerifier> => {
  const { name, keyId, keyMaterial } = fields;
  if (keyMaterial.length !== PUBLIC_KEY_BYTES + 1) {
    return failure(`wrong key length for ${name}`);
  }
  return checkKeyId(fields, keyMaterial, () => verifierFor(name, keyId, keyMaterial.slice(1)));
};

export const mldsaSigner = (fields: KeyFields, clock: () => number): Result<SubtreeCosigner> => {
  const { name, keyId, keyMaterial } = fields;
  if (keyMaterial.length !== SEED_BYTES + 1) {
    return failure(`wrong key length for ${name}`);
  }
  const { publicKey, secretKey } = ml_dsa44.keygen(keyMaterial.slice(1));
  return checkKeyId(fields, mldsaKey(publicKey), () => ({
    name,
    keyId,
    verifier: verifierFor(name, keyId, publicKey),
    sign: async (message: Uint8Array) => {
      const timestamp = BigInt(clock());
      const checkpoint = checkpointOf(message);
      if (checkpoint === undefined) {
        throw new RangeError("ML-DSA-44 cosigners can only sign checkpoints");
      }
      const signed = cosignedSubtree(name, timestamp, checkpoint);
      if (!signed.ok) {
        throw new RangeError(signed.error);
      }
      return concatBytes(encodeUint64(timestamp), ml_dsa44.sign(signed.value, secretKey));
    },
    signSubtree: async (subtree: CosignedSubtree) => {
      const encoded = encodeCosignedSubtree(name, 0n, subtree);
      if (!encoded.ok) {
        throw new RangeError(encoded.error);
      }
      return ml_dsa44.sign(encoded.value, secretKey);
    },
  }));
};

export const mldsaKeyPair = (name: string, seed: Uint8Array): NoteKeyPair => {
  const key = mldsaKey(ml_dsa44.keygen(seed).publicKey);
  return encodeKeyPair({ name, algorithm: ALGORITHM_MLDSA44, seed, signerKeyMaterial: key, verifierKeyMaterial: key });
};
