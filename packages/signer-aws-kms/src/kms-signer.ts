import { GetPublicKeyCommand, SignCommand, type KMSClient, type SigningAlgorithmSpec } from "@aws-sdk/client-kms";
import {
  createRFC6962SignerFrom,
  ed25519VerifierKey,
  parseRFC6962VerifierKey,
  rfc6962VerifierKey,
  verifierFromKey,
  type NoteSigner,
  type NoteVerifier,
  type Result,
} from "@tessellog/core";

const ED25519_SPKI_PREFIX = Uint8Array.of(0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00);
const ED25519_SPKI_BYTES = ED25519_SPKI_PREFIX.length + 32;

export type KmsSigner = NoteSigner & { readonly verifierKey: string };

type KmsKey = { readonly client: KMSClient; readonly keyId: string };

export type KmsSignerOptions = { readonly client: KMSClient; readonly keyId: string; readonly name: string };

const required = <T>(result: Result<T>): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

const signingKey = async ({ client, keyId }: KmsKey, keySpec: string): Promise<Uint8Array | undefined> => {
  const { KeySpec, KeyUsage, PublicKey } = await client.send(new GetPublicKeyCommand({ KeyId: keyId }));
  if (KeySpec !== keySpec) {
    throw new Error(`KMS key ${keyId} is ${KeySpec}, not ${keySpec}`);
  }
  if (KeyUsage !== "SIGN_VERIFY") {
    throw new Error(`KMS key ${keyId} is for ${KeyUsage}, not SIGN_VERIFY`);
  }
  return PublicKey;
};

const signedBy =
  ({ client, keyId }: KmsKey, algorithm: SigningAlgorithmSpec) =>
  async (message: Uint8Array): Promise<Uint8Array> => {
    const { Signature } = await client.send(
      new SignCommand({ KeyId: keyId, Message: message, MessageType: "RAW", SigningAlgorithm: algorithm }),
    );
    return Signature ?? new Uint8Array(0);
  };

const checked = (keyId: string, signer: NoteSigner, verifier: NoteVerifier, verifierKey: string): KmsSigner => ({
  name: signer.name,
  keyId: signer.keyId,
  verifierKey,
  verifier,
  sign: async (message) => {
    const signature = await signer.sign(message);
    if (!(await verifier.verify(message, signature))) {
      throw new Error(`KMS key ${keyId} returned a signature that does not verify`);
    }
    return signature;
  },
});

const rawEd25519Key = (spki: Uint8Array | undefined): Uint8Array | undefined =>
  spki !== undefined && spki.length === ED25519_SPKI_BYTES && ED25519_SPKI_PREFIX.every((byte, i) => spki[i] === byte)
    ? spki.slice(ED25519_SPKI_PREFIX.length)
    : undefined;

export const createKmsSigner = async ({
  client,
  keyId,
  name,
}: KmsSignerOptions): Promise<KmsSigner> => {
  const publicKey = rawEd25519Key(await signingKey({ client, keyId }, "ECC_NIST_EDWARDS25519"));
  if (publicKey === undefined) {
    throw new Error(`KMS key ${keyId} did not return an Ed25519 public key`);
  }
  const verifierKey = required(ed25519VerifierKey({ name, publicKey }));
  const verifier = verifierFromKey(verifierKey);
  const sign = signedBy({ client, keyId }, "ED25519_SHA_512");
  return checked(keyId, { name, keyId: verifier.keyId, sign }, verifier, verifierKey);
};

export const createKmsRFC6962Signer = async ({
  client,
  keyId,
  name,
}: KmsSignerOptions): Promise<KmsSigner> => {
  const publicKeyInfo = (await signingKey({ client, keyId }, "ECC_NIST_P256")) ?? new Uint8Array(0);
  const signer = required(
    createRFC6962SignerFrom({ name, publicKeyInfo, signTreeHead: signedBy({ client, keyId }, "ECDSA_SHA_256") }),
  );
  const verifierKey = rfc6962VerifierKey({ logUrl: name, publicKey: publicKeyInfo });
  if (!verifierKey.ok || !verifierKey.value.startsWith(`${name}+`)) {
    throw new Error(`the log name ${name} must be lower case, without a scheme or a trailing slash`);
  }
  return checked(keyId, signer, required(parseRFC6962VerifierKey(verifierKey.value)), verifierKey.value);
};
