import { createHash, createPublicKey, verify } from "node:crypto";
import { GetPublicKeyCommand, type KMSClient } from "@aws-sdk/client-kms";
import { openNote, parseRFC6962VerifierKey, signNote, type NoteVerifier } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { createKmsRFC6962Signer } from "../src/index.js";
import { flociKms, freshKey } from "./fixtures/floci.js";

const NAME = "ct.example.com/2026h1";
const ROOT = createHash("sha256").digest();
const TEXT = `${NAME}\n5\n${ROOT.toString("base64")}\n`;

const verifierFrom = (vkey: string): NoteVerifier => {
  const parsed = parseRFC6962VerifierKey(vkey);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
};

const withKms = async (test: (client: KMSClient) => Promise<void>): Promise<void> => {
  const client = flociKms();
  try {
    await test(client);
  } finally {
    client.destroy();
  }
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

describe("signing static-CT checkpoints with a P-256 key in AWS KMS", () => {
  it("signs checkpoints that verify with its verifier key", () =>
    withKms(async (client) => {
      const signer = await createKmsRFC6962Signer({ client, keyId: await freshKey(client, "ECC_NIST_P256"), name: NAME });
      const signed = await signNote({ text: TEXT, signers: [signer] });
      if (!signed.ok) throw new Error(signed.error);
      const opened = await openNote({ message: new TextEncoder().encode(signed.value), verifiers: [verifierFrom(signer.verifierKey)] });
      expect(opened.ok && opened.value.text).toBe(TEXT);
    }));

  it("signs the RFC 6962 tree head with the key KMS holds", () =>
    withKms(async (client) => {
      const keyId = await freshKey(client, "ECC_NIST_P256");
      const signer = await createKmsRFC6962Signer({ client, keyId, name: NAME });
      const signature = Buffer.from(await signer.sign(new TextEncoder().encode(TEXT)));
      const input = Buffer.alloc(50);
      input.writeUInt8(1, 1);
      signature.copy(input, 2, 0, 8);
      input.writeBigUInt64BE(5n, 10);
      ROOT.copy(input, 18);
      const { PublicKey } = await client.send(new GetPublicKeyCommand({ KeyId: keyId }));
      const publicKey = createPublicKey({ key: Buffer.from(PublicKey ?? []), format: "der", type: "spki" });
      expect(verify("sha256", input, { key: publicKey, dsaEncoding: "der" }, signature.subarray(12))).toBe(true);
    }));

  it("names its verifier key after the log, with the key ID it signs under", () =>
    withKms(async (client) => {
      const signer = await createKmsRFC6962Signer({ client, keyId: await freshKey(client, "ECC_NIST_P256"), name: NAME });
      const verifier = verifierFrom(signer.verifierKey);
      expect([verifier.name, verifier.keyId]).toEqual([NAME, signer.keyId]);
      const message = new TextEncoder().encode(TEXT);
      expect([signer.verifier?.keyId, await signer.verifier?.verify(message, await signer.sign(message))]).toEqual([signer.keyId, true]);
    }));
});

describe("refusing P-256 keys and signatures it can't use", () => {
  it("refuses a KMS key that is not P-256", () =>
    withKms(async (client) => {
      const keyId = await freshKey(client, "ECC_NIST_EDWARDS25519");
      await expect(createKmsRFC6962Signer({ client, keyId, name: NAME })).rejects.toEqual(
        new Error(`KMS key ${keyId} is ECC_NIST_EDWARDS25519, not ECC_NIST_P256`),
      );
    }));

  it("refuses a P-256 key made for key agreement rather than signing", () =>
    withKms(async (client) => {
      const keyId = await freshKey(client, "ECC_NIST_P256", "KEY_AGREEMENT");
      await expect(createKmsRFC6962Signer({ client, keyId, name: NAME })).rejects.toEqual(
        new Error(`KMS key ${keyId} is for KEY_AGREEMENT, not SIGN_VERIFY`),
      );
    }));

  it.each(["CT.example.com/2026h1", "https://ct.example.com/2026h1", "ct.example.com/2026h1/", "https://"])(
    "refuses the log name %s, which a verifier key would spell differently",
    (name) =>
      withKms(async (client) => {
        const keyId = await freshKey(client, "ECC_NIST_P256");
        await expect(createKmsRFC6962Signer({ client, keyId, name })).rejects.toEqual(
          new Error(`the log name ${name} must be lower case, without a scheme or a trailing slash`),
        );
      }),
  );

  it("refuses an invalid log name", () =>
    withKms(async (client) => {
      const keyId = await freshKey(client, "ECC_NIST_P256");
      await expect(createKmsRFC6962Signer({ client, keyId, name: "two words" })).rejects.toEqual(
        new Error("invalid signer name two words"),
      );
    }));

  it.each<[string, Uint8Array | undefined]>([
    ["no public key", undefined],
    ["a truncated public key", new Uint8Array(90)],
  ])("refuses a KMS key that returns %s", (_, PublicKey) =>
    withKms(async (client) => {
      const keyId = await freshKey(client, "ECC_NIST_P256");
      replacingOutput(client, "GetPublicKeyCommand", (output) => ({ ...output, PublicKey }));
      await expect(createKmsRFC6962Signer({ client, keyId, name: NAME })).rejects.toEqual(
        new Error(`${NAME}: only ECDSA P-256 RFC 6962 keys are supported`),
      );
    }),
  );

  it("passes on errors from KMS", () =>
    withKms(async (client) => {
      await expect(createKmsRFC6962Signer({ client, keyId: "alias/no-such-key", name: NAME })).rejects.toMatchObject({
        name: "NotFoundException",
      });
    }));

  it.each<[string, Uint8Array | undefined]>([
    ["no signature", undefined],
    ["a signature that does not verify", Uint8Array.of(0x30, 0x06, 0x02, 0x01, 0x01, 0x02, 0x01, 0x01)],
  ])("refuses to return %s from KMS", (_, Signature) =>
    withKms(async (client) => {
      const keyId = await freshKey(client, "ECC_NIST_P256");
      const signer = await createKmsRFC6962Signer({ client, keyId, name: NAME });
      replacingOutput(client, "SignCommand", (output) => ({ ...output, Signature }));
      await expect(signer.sign(new TextEncoder().encode(TEXT))).rejects.toEqual(
        new Error(`KMS key ${keyId} returned a signature that does not verify`),
      );
    }),
  );
});
