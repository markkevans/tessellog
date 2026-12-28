import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, hexToBytes } from "@noble/hashes/utils.js";
import { encodeBase64 } from "./base64.js";
import { parseCheckpoint } from "./checkpoint.js";
import { keyLabel } from "./note-format.js";
import { isValidKeyName, splitKeyParts, type NoteSigner, type NoteVerifier } from "./note-keys.js";
import { failure, success, type Result } from "./result.js";
import { decodeUint64, encodeUint64 } from "./uint64.js";

const ALGORITHM_RFC6962_STH = 0x05;
const HASH_SHA256 = 0x04;
const SIGNATURE_ECDSA = 0x03;
const TIMESTAMP_BYTES = 8;
const SIGNATURE_HEADER_BYTES = 4;
const MAX_INT64 = 2n ** 63n - 1n;
const P256_SPKI_PREFIX = hexToBytes("3059301306072a8648ce3d020106082a8648ce3d030107034200");
const P256_SPKI_BYTES = P256_SPKI_PREFIX.length + 65;

const isP256PublicKeyInfo = (der: Uint8Array): boolean =>
  der.length === P256_SPKI_BYTES && P256_SPKI_PREFIX.every((byte, i) => der[i] === byte);

const keyIdOf = (name: string, publicKeyInfo: Uint8Array): number =>
  new DataView(
    sha256(concatBytes(new TextEncoder().encode(`${name}\n`), Uint8Array.of(ALGORITHM_RFC6962_STH), sha256(publicKeyInfo)))
      .buffer,
  ).getUint32(0);

const treeHeadSignatureInput = (name: string, timestamp: bigint, message: Uint8Array): Uint8Array | undefined => {
  const checkpoint = parseCheckpoint(new TextDecoder().decode(message));
  if (!checkpoint.ok || checkpoint.value.origin !== name || checkpoint.value.extensions.length > 0) {
    return undefined;
  }
  return concatBytes(Uint8Array.of(0, 1), encodeUint64(timestamp), encodeUint64(checkpoint.value.size), checkpoint.value.rootHash);
};

const rfc6962Verifier = (name: string, keyId: number, publicKeyInfo: Uint8Array): NoteVerifier => {
  const point = publicKeyInfo.slice(P256_SPKI_PREFIX.length);
  return {
    name,
    keyId,
    verify: async (message: Uint8Array, signature: Uint8Array) => {
      if (signature.length < TIMESTAMP_BYTES + SIGNATURE_HEADER_BYTES) {
        return false;
      }
      const view = new DataView(signature.buffer, signature.byteOffset);
      const der = signature.slice(TIMESTAMP_BYTES + SIGNATURE_HEADER_BYTES);
      const timestamp = decodeUint64(signature);
      const input = treeHeadSignatureInput(name, timestamp, message);
      return (
        timestamp <= MAX_INT64 &&
        signature[TIMESTAMP_BYTES] === HASH_SHA256 &&
        signature[TIMESTAMP_BYTES + 1] === SIGNATURE_ECDSA &&
        view.getUint16(TIMESTAMP_BYTES + 2) === der.length &&
        input !== undefined &&
        p256.verify(der, sha256(input), point, { prehash: false, lowS: false, format: "der" })
      );
    },
  };
};

export const parseRFC6962VerifierKey = (vkey: string): Result<NoteVerifier> => {
  const parts = splitKeyParts(vkey);
  if (!parts.ok) {
    return parts;
  }
  const { name, keyId, keyMaterial } = parts.value;
  const publicKeyInfo = keyMaterial.slice(1);
  if (keyMaterial[0] !== ALGORITHM_RFC6962_STH || !isP256PublicKeyInfo(publicKeyInfo)) {
    return failure(`${name}: only ECDSA P-256 RFC 6962 keys are supported`);
  }
  if (keyIdOf(name, publicKeyInfo) !== keyId) {
    return failure(`key ID does not match key for ${name}`);
  }
  return success(rfc6962Verifier(name, keyId, publicKeyInfo));
};

export const p256PublicKeyInfo = (privateKey: Uint8Array): Uint8Array =>
  concatBytes(P256_SPKI_PREFIX, p256.getPublicKey(privateKey, false));

export const rfc6962VerifierKey = ({
  logUrl,
  publicKey,
}: {
  readonly logUrl: string;
  readonly publicKey: Uint8Array;
}): Result<string> => {
  const name = logUrl.toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (!isValidKeyName(name)) {
    return failure(`invalid log name ${name}`);
  }
  if (!isP256PublicKeyInfo(publicKey)) {
    return failure(`${name}: only ECDSA P-256 RFC 6962 keys are supported`);
  }
  return success(
    `${keyLabel({ name, keyId: keyIdOf(name, publicKey) })}+${encodeBase64(concatBytes(Uint8Array.of(ALGORITHM_RFC6962_STH), publicKey))}`,
  );
};

export const createRFC6962SignerFrom = ({
  name,
  publicKeyInfo,
  signTreeHead,
  clock = Date.now,
}: {
  readonly name: string;
  readonly publicKeyInfo: Uint8Array;
  readonly signTreeHead: (input: Uint8Array) => Promise<Uint8Array>;
  readonly clock?: () => number;
}): Result<NoteSigner> => {
  if (!isValidKeyName(name)) {
    return failure(`invalid signer name ${name}`);
  }
  if (!isP256PublicKeyInfo(publicKeyInfo)) {
    return failure(`${name}: only ECDSA P-256 RFC 6962 keys are supported`);
  }
  const keyId = keyIdOf(name, publicKeyInfo);
  return success({
    name,
    keyId,
    verifier: rfc6962Verifier(name, keyId, publicKeyInfo),
    sign: async (message: Uint8Array) => {
      const timestamp = BigInt(clock());
      const input = treeHeadSignatureInput(name, timestamp, message);
      if (input === undefined) {
        throw new Error(`RFC 6962 signers can only sign checkpoints for ${name} without extensions`);
      }
      const der = await signTreeHead(input);
      const header = new Uint8Array(SIGNATURE_HEADER_BYTES);
      new DataView(header.buffer).setUint16(2, der.length);
      header.set([HASH_SHA256, SIGNATURE_ECDSA], 0);
      return concatBytes(encodeUint64(timestamp), header, der);
    },
  });
};

export const createRFC6962Signer = ({
  name,
  privateKey,
  clock,
}: {
  readonly name: string;
  readonly privateKey: Uint8Array;
  readonly clock?: () => number;
}): Result<NoteSigner> =>
  createRFC6962SignerFrom({
    name,
    publicKeyInfo: p256PublicKeyInfo(privateKey),
    signTreeHead: async (input) => p256.sign(sha256(input), privateKey, { prehash: false, format: "der" }),
    ...(clock === undefined ? {} : { clock }),
  });
