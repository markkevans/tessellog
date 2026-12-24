import { ed25519 } from "@noble/curves/ed25519.js";
import { concatBytes } from "@noble/hashes/utils.js";
import { encodeBase64 } from "./base64.js";
import type { NoteKeyPair } from "./key-generation.js";
import { ALGORITHM_MLDSA44, mldsaKeyPair, mldsaSigner, mldsaVerifier } from "./mldsa-cosignatures.js";
import { keyLabel } from "./note-format.js";
import {
  ALGORITHM_ED25519,
  checkEd25519PublicKey,
  computeKeyId,
  ed25519PublicKey,
  ed25519SignerFields,
  ed25519VerifierFields,
  isValidKeyName,
  SIGNER_KEY_PREFIX,
  splitEd25519Key,
  splitKeyParts,
  verifyEd25519,
  type NoteSigner,
  type NoteVerifier,
} from "./note-keys.js";
import { failure, success, type Result } from "./result.js";

const ALGORITHM_COSIGNATURE_V1 = 0x04;
const TIMESTAMP_BYTES = 8;
const COSIGNATURE_BYTES = TIMESTAMP_BYTES + 64;
const SEED_BYTES = 32;

export type CosignatureAlgorithm = "ed25519" | "ml-dsa-44";

export type Clock = () => number;

const nowInSeconds: Clock = () => Math.floor(Date.now() / 1000);

const cosignatureKey = (publicKey: Uint8Array): Uint8Array =>
  concatBytes(Uint8Array.of(ALGORITHM_COSIGNATURE_V1), publicKey);

const cosignedMessage = (timestamp: bigint, message: Uint8Array): Uint8Array =>
  concatBytes(new TextEncoder().encode(`cosignature/v1\ntime ${timestamp}\n`), message);

const encodeTimestamp = (timestamp: bigint): Uint8Array => {
  const bytes = new Uint8Array(TIMESTAMP_BYTES);
  new DataView(bytes.buffer).setBigUint64(0, timestamp);
  return bytes;
};

const unsupportedCosignatureKey = (name: string): string =>
  `${name} is not an Ed25519 (0x04) or ML-DSA-44 (0x06) cosignature key`;

export const parseCosignerVerifierKey = (vkey: string): Result<NoteVerifier> => {
  const parts = splitKeyParts(vkey);
  if (parts.ok && parts.value.keyMaterial[0] === ALGORITHM_MLDSA44) {
    return mldsaVerifier(parts.value);
  }
  const fields = splitEd25519Key(vkey, { algorithm: ALGORITHM_COSIGNATURE_V1, unsupported: unsupportedCosignatureKey });
  if (!fields.ok) {
    return fields;
  }
  const { name, keyId } = fields.value;
  return checkEd25519PublicKey(fields.value, (publicKey) => ({
    name,
    keyId,
    verify: async (message: Uint8Array, signature: Uint8Array) =>
      signature.length === COSIGNATURE_BYTES &&
      verifyEd25519(
        signature.slice(TIMESTAMP_BYTES),
        cosignedMessage(new DataView(signature.buffer, signature.byteOffset).getBigUint64(0), message),
        publicKey,
      ),
  }));
};

export const cosignatureVerifierKeyFrom = (vkey: string): Result<string> => {
  const fields = ed25519VerifierFields(vkey);
  if (!fields.ok) {
    return fields;
  }
  const { name, publicKey } = fields.value;
  const key = cosignatureKey(publicKey);
  return success(`${keyLabel({ name, keyId: computeKeyId(name, key) })}+${encodeBase64(key)}`);
};

export const parseCosignerKey = (
  skey: string,
  { clock = nowInSeconds }: { readonly clock?: Clock } = {},
): Result<NoteSigner> => {
  const parts = skey.startsWith(SIGNER_KEY_PREFIX) ? splitKeyParts(skey.slice(SIGNER_KEY_PREFIX.length)) : undefined;
  if (parts?.ok && parts.value.keyMaterial[0] === ALGORITHM_MLDSA44) {
    return mldsaSigner(parts.value, clock);
  }
  const fields = ed25519SignerFields(skey);
  if (!fields.ok) {
    return fields;
  }
  const { name, seed } = fields.value;
  return success({
    name,
    keyId: computeKeyId(name, cosignatureKey(ed25519.getPublicKey(seed))),
    sign: async (message: Uint8Array) => {
      const timestamp = BigInt(clock());
      return concatBytes(encodeTimestamp(timestamp), ed25519.sign(cosignedMessage(timestamp, message), seed));
    },
  });
};

const ed25519KeyPair = (name: string, seed: Uint8Array): NoteKeyPair => {
  const publicKey = ed25519.getPublicKey(seed);
  const noteKey = ed25519PublicKey(publicKey);
  const key = cosignatureKey(publicKey);
  return {
    signerKey: `${SIGNER_KEY_PREFIX}${keyLabel({ name, keyId: computeKeyId(name, noteKey) })}+${encodeBase64(
      concatBytes(Uint8Array.of(ALGORITHM_ED25519), seed),
    )}`,
    verifierKey: `${keyLabel({ name, keyId: computeKeyId(name, key) })}+${encodeBase64(key)}`,
  };
};

export const generateCosignerKey = ({
  name,
  algorithm,
  seed = crypto.getRandomValues(new Uint8Array(SEED_BYTES)),
}: {
  readonly name: string;
  readonly algorithm: CosignatureAlgorithm;
  readonly seed?: Uint8Array;
}): Result<NoteKeyPair> => {
  if (!isValidKeyName(name)) {
    return failure(`invalid key name ${JSON.stringify(name)}`);
  }
  if (seed.length !== SEED_BYTES) {
    return failure(`seed must be ${SEED_BYTES} bytes`);
  }
  return success(algorithm === "ed25519" ? ed25519KeyPair(name, seed) : mldsaKeyPair(name, seed));
};
