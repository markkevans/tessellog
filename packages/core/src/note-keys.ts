import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes } from "@noble/hashes/utils.js";
import { decodeBase64 } from "./base64.js";
import { failure, success, type Result } from "./result.js";

export const ALGORITHM_ED25519 = 0x01;
export const ED25519_KEY_BYTES = 32;
const ED25519_SIGNATURE_BYTES = 64;
const ED25519_POINT_BYTES = 32;
export const SIGNER_KEY_PREFIX = "PRIVATE+KEY+";
const KEY_ID_HEX = /^[0-9a-fA-F]{8}$/;
const WHITESPACE = /\p{White_Space}/u;

export type CosignedSubtree = {
  readonly origin: string;
  readonly start: bigint;
  readonly end: bigint;
  readonly hash: Uint8Array;
};

export interface NoteSigner {
  readonly name: string;
  readonly keyId: number;
  sign(message: Uint8Array): Promise<Uint8Array>;
  readonly verifier?: NoteVerifier;
  readonly signSubtree?: (subtree: CosignedSubtree) => Promise<Uint8Array>;
}

export interface NoteVerifier {
  readonly name: string;
  readonly keyId: number;
  verify(message: Uint8Array, signature: Uint8Array): Promise<boolean>;
  readonly verifySubtree?: (subtree: CosignedSubtree, signature: Uint8Array) => Promise<boolean>;
}

export type KeyFields = {
  readonly name: string;
  readonly keyId: number;
  readonly keyMaterial: Uint8Array;
};

export const isValidKeyName = (name: string): boolean =>
  name !== "" && !name.includes("+") && !WHITESPACE.test(name);

export const computeKeyId = (name: string, publicKey: Uint8Array): number =>
  new DataView(
    sha256(concatBytes(new TextEncoder().encode(`${name}\n`), publicKey)).buffer,
  ).getUint32(0);

type KeyAlgorithm = {
  readonly algorithm: number;
  readonly unsupported: (name: string) => string;
};

const ED25519: KeyAlgorithm = {
  algorithm: ALGORITHM_ED25519,
  unsupported: (name) => `unsupported key encoding for ${name}`,
};

export const splitKeyParts = (key: string, malformed = `malformed key ${key}`): Result<KeyFields> => {
  const [name = "", keyIdHex = "", ...rest] = key.split("+");
  const keyMaterial = decodeBase64(rest.join("+"));
  if (rest.length === 0 || !isValidKeyName(name) || !KEY_ID_HEX.test(keyIdHex) || keyMaterial === undefined) {
    return failure(malformed);
  }
  return success({ name, keyId: parseInt(keyIdHex, 16), keyMaterial });
};

export const splitEd25519Key = (
  key: string,
  { algorithm, unsupported }: KeyAlgorithm,
  malformed?: string,
): Result<KeyFields> => {
  const parts = splitKeyParts(key, malformed);
  if (!parts.ok) {
    return parts;
  }
  const { name, keyId, keyMaterial } = parts.value;
  if (keyMaterial[0] !== algorithm) {
    return failure(unsupported(name));
  }
  if (keyMaterial.length !== ED25519_KEY_BYTES + 1) {
    return failure(`wrong key length for ${name}`);
  }
  return success({ name, keyId, keyMaterial });
};

export const checkKeyId = <T>(
  { name, keyId }: KeyFields,
  publicKey: Uint8Array,
  build: () => T,
): Result<T> =>
  computeKeyId(name, publicKey) === keyId
    ? success(build())
    : failure(`key ID does not match key for ${name}`);

export const ed25519PublicKey = (raw: Uint8Array): Uint8Array =>
  concatBytes(Uint8Array.of(ALGORITHM_ED25519), raw);

export type VerifierKeyFields = {
  readonly name: string;
  readonly keyId: number;
  readonly publicKey: Uint8Array;
};

export type SignerKeyFields = {
  readonly name: string;
  readonly keyId: number;
  readonly seed: Uint8Array;
};

type EdwardsPoint = ReturnType<typeof ed25519.Point.fromBytes>;

const strictlyDecoded = (encoded: Uint8Array): EdwardsPoint | undefined => {
  try {
    return ed25519.Point.fromBytes(encoded, false);
  } catch {
    return undefined;
  }
};

export const verifyEd25519 = (
  signature: Uint8Array,
  message: Uint8Array,
  publicKey: Uint8Array,
): boolean =>
  signature.length === ED25519_SIGNATURE_BYTES &&
  strictlyDecoded(signature.slice(0, ED25519_POINT_BYTES))?.isTorsionFree() === true &&
  ed25519.verify(signature, message, publicKey, { zip215: false });

const isSafeEd25519PublicKey = (publicKey: Uint8Array): boolean => {
  const point = strictlyDecoded(publicKey);
  return point !== undefined && !point.isSmallOrder() && point.isTorsionFree();
};

export const checkEd25519PublicKey = <T>(
  fields: KeyFields,
  build: (publicKey: Uint8Array) => T,
): Result<T> => {
  const { name, keyMaterial } = fields;
  const publicKey = keyMaterial.slice(1);
  return isSafeEd25519PublicKey(publicKey)
    ? checkKeyId(fields, keyMaterial, () => build(publicKey))
    : failure(`${name} is not a safe Ed25519 public key: it has small order, a torsion component or a non-canonical encoding`);
};

export const ed25519VerifierFields = (vkey: string): Result<VerifierKeyFields> => {
  const fields = splitEd25519Key(vkey, ED25519);
  if (!fields.ok) {
    return fields;
  }
  const { name, keyId } = fields.value;
  return checkEd25519PublicKey(fields.value, (publicKey) => ({ name, keyId, publicKey }));
};

export const ed25519SignerFields = (skey: string): Result<SignerKeyFields> => {
  if (!skey.startsWith(SIGNER_KEY_PREFIX)) {
    return failure("signer key must start with PRIVATE+KEY+");
  }
  const fields = splitEd25519Key(skey.slice(SIGNER_KEY_PREFIX.length), ED25519, "malformed signer key");
  if (!fields.ok) {
    return fields;
  }
  const { name, keyId, keyMaterial } = fields.value;
  const seed = keyMaterial.slice(1);
  return checkKeyId(fields.value, ed25519PublicKey(ed25519.getPublicKey(seed)), () => ({
    name,
    keyId,
    seed,
  }));
};

const ed25519NoteVerifier = (name: string, keyId: number, publicKey: Uint8Array): NoteVerifier => ({
  name,
  keyId,
  verify: async (message: Uint8Array, signature: Uint8Array) => verifyEd25519(signature, message, publicKey),
});

export const parseVerifierKey = (vkey: string): Result<NoteVerifier> => {
  const fields = ed25519VerifierFields(vkey);
  if (!fields.ok) {
    return fields;
  }
  const { name, keyId, publicKey } = fields.value;
  return success(ed25519NoteVerifier(name, keyId, publicKey));
};

export const parseSignerKey = (skey: string): Result<NoteSigner> => {
  const fields = ed25519SignerFields(skey);
  if (!fields.ok) {
    return fields;
  }
  const { name, keyId, seed } = fields.value;
  return success({
    name,
    keyId,
    sign: async (message: Uint8Array) => ed25519.sign(message, seed),
    verifier: ed25519NoteVerifier(name, keyId, ed25519.getPublicKey(seed)),
  });
};
