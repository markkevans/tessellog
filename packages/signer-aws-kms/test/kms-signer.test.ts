import { createPublicKey, verify } from "node:crypto";
import { GetPublicKeyCommand, type KMSClient } from "@aws-sdk/client-kms";
import { openNote, signNote, verifierFromKey } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { createKmsSigner } from "../src/index.js";
import { flociKms, freshKey } from "./fixtures/floci.js";

const NAME = "example.com/kms-log";
const TEXT = "example.com/kms-log\n1\nKgsoAYB0rgVZlZrMHTCSZvhuY2JLVtjxUAe24RdmuGo=\n";

const withKms = async (test: (client: KMSClient) => Promise<void>): Promise<void> => {
  const client = flociKms();
  try {
    await test(client);
  } finally {
    client.destroy();
  }
};

const kmsPublicKey = async (client: KMSClient, keyId: string): Promise<Uint8Array> => {
  const { PublicKey } = await client.send(new GetPublicKeyCommand({ KeyId: keyId }));
  if (PublicKey === undefined) {
    throw new Error("Floci returned no public key");
  }
  return PublicKey;
};

const replacingOutput = (client: KMSClient, command: string, replace: <T extends object>(output: T) => T): void => {
  client.middlewareStack.add(
    (next, context) => async (args) => {
      const result = await next(args);
      return context.commandName === command ? { ...result, output: replace(result.output) } : result;
    },
    { step: "initialize" },
  );
};

describe("signing checkpoints with an Ed25519 key in AWS KMS", () => {
  it("signs notes that verify with its verifier key", () =>
    withKms(async (client) => {
      const signer = await createKmsSigner({ client, keyId: await freshKey(client, "ECC_NIST_EDWARDS25519"), name: NAME });
      const signed = await signNote({ text: TEXT, signers: [signer] });
      if (!signed.ok) throw new Error(signed.error);
      const opened = await openNote({ message: new TextEncoder().encode(signed.value), verifiers: [verifierFromKey(signer.verifierKey)] });
      expect(opened.ok && opened.value.text).toBe(TEXT);
    }));

  it("signs with the key KMS holds, so the signature verifies against KMS's own public key", () =>
    withKms(async (client) => {
      const keyId = await freshKey(client, "ECC_NIST_EDWARDS25519");
      const signer = await createKmsSigner({ client, keyId, name: NAME });
      const message = new TextEncoder().encode(TEXT);
      const signature = await signer.sign(message);
      const publicKey = createPublicKey({ key: Buffer.from(await kmsPublicKey(client, keyId)), format: "der", type: "spki" });
      expect(verify(null, message, publicKey, signature)).toBe(true);
    }));

  it("names its verifier key after the log, with the key ID it signs under", () =>
    withKms(async (client) => {
      const signer = await createKmsSigner({ client, keyId: await freshKey(client, "ECC_NIST_EDWARDS25519"), name: NAME });
      const verifier = verifierFromKey(signer.verifierKey);
      expect([verifier.name, verifier.keyId, signer.name]).toEqual([NAME, signer.keyId, NAME]);
      const message = new TextEncoder().encode(TEXT);
      expect([signer.verifier?.keyId, await signer.verifier?.verify(message, await signer.sign(message))]).toEqual([signer.keyId, true]);
    }));
});

describe("refusing keys and signatures it can't use", () => {
  it("refuses a KMS key that is not Ed25519", () =>
    withKms(async (client) => {
      const keyId = await freshKey(client, "ECC_NIST_P256");
      await expect(createKmsSigner({ client, keyId, name: NAME })).rejects.toEqual(
        new Error(`KMS key ${keyId} is ECC_NIST_P256, not ECC_NIST_EDWARDS25519`),
      );
    }));

  it("refuses an invalid log name", () =>
    withKms(async (client) => {
      const keyId = await freshKey(client, "ECC_NIST_EDWARDS25519");
      await expect(createKmsSigner({ client, keyId, name: "two words" })).rejects.toEqual(
        new Error('invalid key name "two words"'),
      );
    }));

  it.each<[string, Uint8Array | undefined]>([
    ["no public key", undefined],
    ["a public key in another format", Uint8Array.of(0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x71, 0x03, 0x21, 0x00, ...new Uint8Array(32))],
    ["a truncated public key", Uint8Array.of(0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00, ...new Uint8Array(31))],
  ])("refuses a KMS key that returns %s", (_, PublicKey) =>
    withKms(async (client) => {
      const keyId = await freshKey(client, "ECC_NIST_EDWARDS25519");
      replacingOutput(client, "GetPublicKeyCommand", (output) => ({ ...output, PublicKey }));
      await expect(createKmsSigner({ client, keyId, name: NAME })).rejects.toEqual(
        new Error(`KMS key ${keyId} did not return an Ed25519 public key`),
      );
    }),
  );

  it("passes on errors from KMS", () =>
    withKms(async (client) => {
      await expect(createKmsSigner({ client, keyId: "alias/no-such-key", name: NAME })).rejects.toMatchObject({ name: "NotFoundException" });
    }));

  it.each<[string, Uint8Array | undefined]>([
    ["no signature", undefined],
    ["a signature that does not verify", new Uint8Array(64)],
  ])("refuses to return %s from KMS", (_, Signature) =>
    withKms(async (client) => {
      const keyId = await freshKey(client, "ECC_NIST_EDWARDS25519");
      const signer = await createKmsSigner({ client, keyId, name: NAME });
      replacingOutput(client, "SignCommand", (output) => ({ ...output, Signature }));
      await expect(signer.sign(new TextEncoder().encode(TEXT))).rejects.toEqual(
        new Error(`KMS key ${keyId} returned a signature that does not verify`),
      );
    }),
  );
});
