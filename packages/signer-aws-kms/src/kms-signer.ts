import { GetPublicKeyCommand, SignCommand, type KMSClient } from "@aws-sdk/client-kms";
import { ed25519VerifierKey, verifierFromKey, type NoteSigner } from "@tessellog/core";

const KEY_SPEC = "ECC_NIST_EDWARDS25519";
const ED25519_SPKI_PREFIX = Uint8Array.of(0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00);
const SPKI_BYTES = ED25519_SPKI_PREFIX.length + 32;

export type KmsSigner = NoteSigner & { readonly verifierKey: string };

const rawEd25519Key = (spki: Uint8Array | undefined): Uint8Array | undefined =>
  spki !== undefined && spki.length === SPKI_BYTES && ED25519_SPKI_PREFIX.every((byte, i) => spki[i] === byte)
    ? spki.slice(ED25519_SPKI_PREFIX.length)
    : undefined;

export const createKmsSigner = async ({
  client,
  keyId,
  name,
}: {
  readonly client: KMSClient;
  readonly keyId: string;
  readonly name: string;
}): Promise<KmsSigner> => {
  const { KeySpec, PublicKey } = await client.send(new GetPublicKeyCommand({ KeyId: keyId }));
  if (KeySpec !== KEY_SPEC) {
    throw new Error(`KMS key ${keyId} is ${KeySpec}, not ${KEY_SPEC}`);
  }
  const publicKey = rawEd25519Key(PublicKey);
  if (publicKey === undefined) {
    throw new Error(`KMS key ${keyId} did not return an Ed25519 public key`);
  }
  const verifierKey = ed25519VerifierKey({ name, publicKey });
  if (!verifierKey.ok) {
    throw new Error(verifierKey.error);
  }
  const verifier = verifierFromKey(verifierKey.value);
  return {
    name,
    keyId: verifier.keyId,
    verifierKey: verifierKey.value,
    sign: async (message) => {
      const { Signature } = await client.send(
        new SignCommand({ KeyId: keyId, Message: message, MessageType: "RAW", SigningAlgorithm: "ED25519_SHA_512" }),
      );
      if (Signature === undefined || !(await verifier.verify(message, Signature))) {
        throw new Error(`KMS key ${keyId} returned a signature that does not verify`);
      }
      return Signature;
    },
  };
};
