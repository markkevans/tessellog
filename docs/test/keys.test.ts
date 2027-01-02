import { generateKeyPairSync, sign, verify, type KeyObject } from "node:crypto";
import { createMemoryDriver } from "@tessellog/appender";
import { ed25519VerifierKey, openNote, signNote, verifierFromKey } from "@tessellog/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hsmSigner } from "../snippets/keys/hsm-signer.js";
import { appenderSigningWithKms } from "../snippets/keys/kms.js";
import { kmsKeyWithAlias, useFloci } from "./fixtures/floci.js";
import { logKeys, ORIGIN } from "./fixtures/served-log.js";

const CHECKPOINT = `${ORIGIN}\n0\n47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=\n`;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const rawPublicKey = (publicKey: KeyObject): Uint8Array => new Uint8Array(publicKey.export({ format: "der", type: "spki" }).subarray(-32));

const fakeHsm = (signature: (message: Uint8Array, privateKey: KeyObject) => Uint8Array) => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    publicKey,
    hsm: { publicKey: async () => rawPublicKey(publicKey), signEd25519: async (message: Uint8Array) => signature(message, privateKey) },
  };
};

describe("the keys guide's additional signers", () => {
  it("starts with a second signer of the same name and shuts down", async () => {
    const [current, next] = [logKeys(), logKeys()];
    vi.stubEnv("LOG_PRIVATE_KEY", current.signerKey);
    vi.stubEnv("LOG_NEXT_PRIVATE_KEY", next.signerKey);
    await expect(import("../snippets/keys/signers.js")).resolves.toBeDefined();
  });
});

describe("the keys guide's HSM signer", () => {
  it("returns the device's signatures, which node:crypto verifies with the device's public key", async () => {
    const { publicKey, hsm } = fakeHsm((message, privateKey) => new Uint8Array(sign(null, message, privateKey)));
    const signer = await hsmSigner(hsm, ORIGIN);
    const message = new TextEncoder().encode(CHECKPOINT);
    expect(verify(null, message, publicKey, await signer.sign(message))).toBe(true);
  });

  it("signs checkpoints that open with the verifier key formatted from the device's public key", async () => {
    const { publicKey, hsm } = fakeHsm((message, privateKey) => new Uint8Array(sign(null, message, privateKey)));
    const signer = await hsmSigner(hsm, ORIGIN);
    const signed = await signNote({ text: CHECKPOINT, signers: [signer] });
    const verifierKey = ed25519VerifierKey({ name: ORIGIN, publicKey: rawPublicKey(publicKey) });
    if (!signed.ok || !verifierKey.ok) throw new Error("could not sign or format the key");
    const opened = await openNote({ message: new TextEncoder().encode(signed.value), verifiers: [verifierFromKey(verifierKey.value)] });
    expect(opened.ok && opened.value.verifiedSignatures.map(({ name }) => name)).toEqual([ORIGIN]);
  });

  it("refuses a signature from the device that doesn't verify", async () => {
    const { hsm } = fakeHsm(() => new Uint8Array(64));
    const signer = await hsmSigner(hsm, ORIGIN);
    await expect(signer.sign(new TextEncoder().encode(CHECKPOINT))).rejects.toEqual(new Error("the HSM returned a signature that does not verify"));
  });
});

describe("the keys guide's KMS signer", () => {
  it("publishes checkpoints that open with the verifier key it prints", async () => {
    useFloci();
    await kmsKeyWithAlias("alias/my-log", "ECC_NIST_EDWARDS25519");
    const printed = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const driver = createMemoryDriver();
    const appender = await appenderSigningWithKms(driver);
    await appender.add(new TextEncoder().encode("signed in KMS"));
    await appender.shutdown();
    const checkpoint = await driver.readCheckpoint();
    if (checkpoint === undefined) throw new Error("no checkpoint was published");
    const verifierKey = String(printed.mock.calls[0]?.[0]).replace("give clients this verifier key: ", "");
    const opened = await openNote({ message: checkpoint, verifiers: [verifierFromKey(verifierKey)] });
    expect(opened.ok && opened.value.verifiedSignatures.map(({ name }) => name)).toEqual([ORIGIN]);
  }, 30_000);
});
