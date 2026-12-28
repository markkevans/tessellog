import { ed25519 } from "@noble/curves/ed25519.js";
import { concatBytes } from "@noble/hashes/utils.js";
import { encodeKeyPair, keyInputsProblem, SEED_BYTES, type NoteKeyPair } from "./key-generation.js";
import { ALGORITHM_MLDSA44, mldsaKeyPair, mldsaSigner, mldsaVerifier, type SubtreeCosigner, type SubtreeVerifier } from "./mldsa-cosignatures.js";
import { formatVerifierKey } from "./note-format.js";
import {
  ALGORITHM_ED25519,
  checkEd25519PublicKey,
  computeKeyId,
  ed25519PublicKey,
  ed25519SignerFields,
  ed25519VerifierFields,
  SIGNER_KEY_PREFIX,
  splitEd25519Key,
  splitKeyParts,
  verifyEd25519,
  type NoteSigner,
  type NoteVerifier,
} from "./note-keys.js";
import { failure, success, type Result } from "./result.js";
import { decodeUint64, encodeUint64, UINT64_BYTES } from "./uint64.js";

const ALGORITHM_COSIGNATURE_V1 = 0x04;
const COSIGNATURE_BYTES = UINT64_BYTES + 64;

export type CosignatureAlgorithm = "ed25519" | "ml-dsa-44";

export type Clock = () => number;

const nowInSeconds: Clock = () => Math.floor(Date.now() / 1000);

const cosignatureKey = (publicKey: Uint8Array): Uint8Array =>
  concatBytes(Uint8Array.of(ALGORITHM_COSIGNATURE_V1), publicKey);

const cosignedMessage = (timestamp: bigint, message: Uint8Array): Uint8Array =>
  concatBytes(new TextEncoder().encode(`cosignature/v1\ntime ${timestamp}\n`), message);

const unsupportedCosignatureKey = (name: string): string =>
  `${name} is not an Ed25519 (0x04) or ML-DSA-44 (0x06) cosignature key`;

const mldsaVerifierKey = (vkey: string): Result<SubtreeVerifier> | undefined => {
  const parts = splitKeyParts(vkey);
  return parts.ok && parts.value.keyMaterial[0] === ALGORITHM_MLDSA44 ? mldsaVerifier(parts.value) : undefined;
};

const mldsaSignerKey = (skey: string, clock: Clock): Result<SubtreeCosigner> | undefined => {
  const parts = skey.startsWith(SIGNER_KEY_PREFIX) ? splitKeyParts(skey.slice(SIGNER_KEY_PREFIX.length)) : undefined;
  return parts?.ok && parts.value.keyMaterial[0] === ALGORITHM_MLDSA44 ? mldsaSigner(parts.value, clock) : undefined;
};

export const parseCosignerVerifierKey = (vkey: string): Result<NoteVerifier> => {
  const mldsa = mldsaVerifierKey(vkey);
  if (mldsa !== undefined) {
    return mldsa;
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
        signature.slice(UINT64_BYTES),
        cosignedMessage(decodeUint64(signature), message),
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
  return success(formatVerifierKey({ name, keyId: computeKeyId(name, key), keyMaterial: key }));
};

export const parseCosignerKey = (
  skey: string,
  { clock = nowInSeconds }: { readonly clock?: Clock } = {},
): Result<NoteSigner> => {
  const mldsa = mldsaSignerKey(skey, clock);
  if (mldsa !== undefined) {
    return mldsa;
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
      return concatBytes(encodeUint64(timestamp), ed25519.sign(cosignedMessage(timestamp, message), seed));
    },
  });
};

const ed25519KeyPair = (name: string, seed: Uint8Array): NoteKeyPair => {
  const publicKey = ed25519.getPublicKey(seed);
  return encodeKeyPair({
    name,
    algorithm: ALGORITHM_ED25519,
    seed,
    signerKeyMaterial: ed25519PublicKey(publicKey),
    verifierKeyMaterial: cosignatureKey(publicKey),
  });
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
  const problem = keyInputsProblem({ name, seed });
  if (problem !== undefined) {
    return failure(problem);
  }
  return success(algorithm === "ed25519" ? ed25519KeyPair(name, seed) : mldsaKeyPair(name, seed));
};

const ONLY_MLDSA = "only ML-DSA-44 keys can sign subtrees";

export const parseSubtreeVerifierKey = (vkey: string): Result<SubtreeVerifier> => {
  const mldsa = mldsaVerifierKey(vkey);
  if (mldsa !== undefined) {
    return mldsa;
  }
  const verifier = parseCosignerVerifierKey(vkey);
  return verifier.ok ? failure(ONLY_MLDSA) : verifier;
};

export const parseSubtreeCosignerKey = (
  skey: string,
  { clock = nowInSeconds }: { readonly clock?: Clock } = {},
): Result<SubtreeCosigner> => {
  const mldsa = mldsaSignerKey(skey, clock);
  if (mldsa !== undefined) {
    return mldsa;
  }
  const signer = parseCosignerKey(skey, { clock });
  return signer.ok ? failure(ONLY_MLDSA) : signer;
};
