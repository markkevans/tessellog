import { createHash, generateKeyPairSync, sign, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createRFC6962Signer,
  createRFC6962SignerFrom,
  formatCheckpoint,
  openNote,
  p256PublicKeyInfo,
  parseRFC6962VerifierKey,
  rfc6962VerifierKey,
  rootHash,
  signNote,
  type NoteVerifier,
} from "../src/index.js";

const ROME_CHECKPOINT =
  "rome.ct.filippo.io/2024h1\n115474666\n2q1K6aiIJR+F7TyhiWOghoWOjY0/3dVBLsBbAvB4xCw=\n\n— rome.ct.filippo.io/2024h1 ePSrrgAAAY5+gVlSBAMARzBFAiEAv8bOMzo3Ed/GbU9fzzJvaStX6i8xTsmEF+NqvpGhIO0CIEn1X+zzVEerdix64GEn97XCXObA2G5JQ8UDDqCKdG5m\n";
const ROME_VKEY =
  "rome.ct.filippo.io/2024h1+78f4abae+BTBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABAFzPC3fap+uINc1RQ4eRbYMUt84+bKkA8GDLN8KwVdzAgYhYSv4kS8XSheGLAHCWhIJTJbuC3sL88bNMTtrsBM=";
const ROME_PUBLIC_KEY =
  "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEAXM8Ld9qn64g1zVFDh5FtgxS3zj5sqQDwYMs3wrBV3MCBiFhK/iRLxdKF4YsAcJaEglMlu4Lewvzxs0xO2uwEw==";
const ARGON_PUBLIC_KEY =
  "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEHblsqctplMVc5ramA7vSuNxUQxcomQwGAVAdnWTAWUYr3MgDHQW0LagJ95lB7QT75Ve6JgT2EVLOFGU7L3YrwA==";
const ARGON_VKEY =
  "ct.googleapis.com/logs/us1/argon2024+7deb49d0+BTBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABB25bKnLaZTFXOa2pgO70rjcVEMXKJkMBgFQHZ1kwFlGK9zIAx0FtC2oCfeZQe0E++VXuiYE9hFSzhRlOy92K8A=";
const RSA_PUBLIC_KEY_VKEY =
  "rsa.example/log+00000000+BTBcMA0GCSqGSIb3DQEBAQUAA0sAMEgCQQC7";

const base64 = (text: string): Uint8Array => Uint8Array.from(Buffer.from(text, "base64"));
const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

const verifier = (vkey: string): NoteVerifier => {
  const parsed = parseRFC6962VerifierKey(vkey);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  return parsed.value;
};

describe("verifying RFC 6962 tree-head note signatures", () => {
  it("verifies a checkpoint published by a real static-CT log", async () => {
    const opened = await openNote({ message: utf8(ROME_CHECKPOINT), verifiers: [verifier(ROME_VKEY)] });
    expect(opened.ok && opened.value.verifiedSignatures.map(({ keyId }) => keyId)).toEqual([0x78f4abae]);
  });

  it("rejects the checkpoint once its contents change", async () => {
    const tampered = ROME_CHECKPOINT.replace("115474666", "115474667");
    expect(await openNote({ message: utf8(tampered), verifiers: [verifier(ROME_VKEY)] })).toEqual({
      ok: false,
      error: "invalid signature for key rome.ct.filippo.io/2024h1+78f4abae",
    });
  });

  it("rejects a signature too short to hold a timestamp and signature", async () => {
    expect(await verifier(ROME_VKEY).verify(utf8("x\n"), new Uint8Array(4))).toBe(false);
  });
});

describe("refusing malformed RFC 6962 signatures, as Go does", () => {
  const ROME_NAME = "rome.ct.filippo.io/2024h1";
  const ROME_TEXT = ROME_CHECKPOINT.slice(0, ROME_CHECKPOINT.indexOf("\n\n") + 1);
  const ROME_HIGH_S_SIGNATURE =
    "ePSrrgAAAY5+gVlSBAMASDBGAiEAv8bOMzo3Ed/GbU9fzzJvaStX6i8xTsmEF+NqvpGhIO0CIQC2CqASDKu4VYnThR+e2AhJ+ooT7M6pVUEutrwice626w==";
  const romeSignature = (): Uint8Array => base64(ROME_CHECKPOINT.trimEnd().split(" ").at(-1) ?? "");
  const romeNoteWith = (signature: Uint8Array): Uint8Array =>
    utf8(`${ROME_TEXT}\n— ${ROME_NAME} ${Buffer.from(signature).toString("base64")}\n`);
  const flipLowBit = (bytes: Uint8Array, index: number): Uint8Array =>
    Uint8Array.from(bytes, (byte, i) => (i === index ? byte ^ 1 : byte));

  it.each([
    ["a hash algorithm other than SHA-256", 12],
    ["a signature algorithm other than ECDSA", 13],
    ["a length that disagrees with the signature", 15],
  ])("refuses an otherwise valid signature declaring %s", async (_, index) => {
    expect(
      await openNote({ message: romeNoteWith(flipLowBit(romeSignature(), index)), verifiers: [verifier(ROME_VKEY)] }),
    ).toEqual({ ok: false, error: "invalid signature for key rome.ct.filippo.io/2024h1+78f4abae" });
  });

  it.each([
    ["no DER at all", []],
    ["DER that does not parse", [0x01, 0x02]],
  ])("refuses a signature with a well-formed header but %s", async (_, der) => {
    const keyIdTimestampAndAlgorithms = romeSignature().slice(0, 14);
    const signature = Uint8Array.from([...keyIdTimestampAndAlgorithms, 0, der.length, ...der]);
    expect(
      await openNote({ message: romeNoteWith(signature), verifiers: [verifier(ROME_VKEY)] }),
    ).toEqual({ ok: false, error: "invalid signature for key rome.ct.filippo.io/2024h1+78f4abae" });
  });

  it("accepts a high-S signature, which Go's ecdsa.VerifyASN1 and OpenSSL accept", async () => {
    const opened = await openNote({ message: romeNoteWith(base64(ROME_HIGH_S_SIGNATURE)), verifiers: [verifier(ROME_VKEY)] });
    expect(opened.ok).toBe(true);
  });
});

describe("formatting RFC 6962 verifier keys", () => {
  it.each([
    ["https://ct.googleapis.com/logs/us1/argon2024/", ARGON_PUBLIC_KEY, ARGON_VKEY],
    ["https://rome.ct.filippo.io/2024h1/", ROME_PUBLIC_KEY, ROME_VKEY],
    ["http://rome.ct.filippo.io/2024h1/", ROME_PUBLIC_KEY, ROME_VKEY],
    ["ct.googleapis.com/logs/us1/argon2024/", ARGON_PUBLIC_KEY, ARGON_VKEY],
    ["ct.googleapis.com/logs/us1/argon2024", ARGON_PUBLIC_KEY, ARGON_VKEY],
  ])("formats %s exactly as Go's RFC6962VerifierString does", (logUrl, publicKey, vkey) => {
    expect(rfc6962VerifierKey({ logUrl, publicKey: base64(publicKey) })).toEqual({ ok: true, value: vkey });
  });

  it("removes a scheme only from the start of the log URL", () => {
    const formatted = rfc6962VerifierKey({ logUrl: "ct.example/log/https://mirror", publicKey: base64(ARGON_PUBLIC_KEY) });
    expect(formatted.ok && formatted.value.split("+")[0]).toBe("ct.example/log/https://mirror");
  });

  it("refuses a log URL that is not a valid key name", () => {
    expect(
      rfc6962VerifierKey({ logUrl: "ct.googleapis.com/logs/us1/argon2024+cheese", publicKey: base64(ARGON_PUBLIC_KEY) }),
    ).toEqual({ ok: false, error: "invalid log name ct.googleapis.com/logs/us1/argon2024+cheese" });
  });

  it("refuses a public key that is not a P-256 SubjectPublicKeyInfo, such as the bare point", () => {
    expect(rfc6962VerifierKey({ logUrl: "rome.ct.filippo.io/2024h1", publicKey: base64(ROME_PUBLIC_KEY).slice(-65) })).toEqual({
      ok: false,
      error: "rome.ct.filippo.io/2024h1: only ECDSA P-256 RFC 6962 keys are supported",
    });
  });
});

describe("parsing RFC 6962 verifier keys", () => {
  it("refuses a key string that is not a verifier key at all", () => {
    expect(parseRFC6962VerifierKey("not a key")).toEqual({ ok: false, error: "malformed key not a key" });
  });

  it("refuses keys other than ECDSA P-256", () => {
    expect(parseRFC6962VerifierKey(RSA_PUBLIC_KEY_VKEY)).toEqual({
      ok: false,
      error: "rsa.example/log: only ECDSA P-256 RFC 6962 keys are supported",
    });
  });

  it.each([
    ["a P-256 key info one byte short", 0x05, (spki: Uint8Array) => spki.subarray(0, -1)],
    ["key info naming another curve", 0x05, (spki: Uint8Array) => Uint8Array.from(spki, (b, i) => (i === 22 ? 0x08 : b))],
    ["a P-256 key under the Ed25519 algorithm byte", 0x01, (spki: Uint8Array) => spki],
  ])("refuses %s even when its key ID matches", (_, algorithm, edit) => {
    const name = "rome.ct.filippo.io/2024h1";
    const spki = edit(base64(ROME_PUBLIC_KEY));
    const keyId = createHash("sha256")
      .update(`${name}\n`)
      .update(Uint8Array.of(0x05))
      .update(createHash("sha256").update(spki).digest())
      .digest()
      .subarray(0, 4)
      .toString("hex");
    const vkey = `${name}+${keyId}+${Buffer.concat([Uint8Array.of(algorithm), spki]).toString("base64")}`;
    expect(parseRFC6962VerifierKey(vkey)).toEqual({
      ok: false,
      error: "rome.ct.filippo.io/2024h1: only ECDSA P-256 RFC 6962 keys are supported",
    });
  });

  it("refuses a key whose key ID does not match", () => {
    expect(parseRFC6962VerifierKey(ROME_VKEY.replace("78f4abae", "78f4abaf"))).toEqual({
      ok: false,
      error: "key ID does not match key for rome.ct.filippo.io/2024h1",
    });
  });

  it("refuses a key of another signature type", () => {
    expect(parseRFC6962VerifierKey("PeterNeumann+c74f20a3+ARpc2QcUPDhMQegwxbzhKqiBfsVkmqq/LDE4izWy10TW")).toEqual({
      ok: false,
      error: "PeterNeumann: only ECDSA P-256 RFC 6962 keys are supported",
    });
  });
});

describe("signing RFC 6962 tree heads", () => {
  const privateKey = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
  const name = "log.example/2026";
  const signer = () => {
    const created = createRFC6962Signer({ name, privateKey, clock: () => 1_794_177_863_000 });
    if (!created.ok) {
      throw new Error(created.error);
    }
    return created.value;
  };
  const matchingVerifier = () => {
    const vkey = rfc6962VerifierKey({ logUrl: name, publicKey: p256PublicKeyInfo(privateKey) });
    if (!vkey.ok) {
      throw new Error(vkey.error);
    }
    return verifier(vkey.value);
  };
  const checkpointText = (origin: string, extensions: readonly string[] = []) =>
    formatCheckpoint({ origin, size: 5n, rootHash: rootHash([]), extensions });

  it("carries the verifier for its own key", async () => {
    const created = signer();
    const signature = await created.sign(utf8(checkpointText(name)));
    expect([created.verifier?.name, created.verifier?.keyId]).toEqual([matchingVerifier().name, matchingVerifier().keyId]);
    expect(await created.verifier?.verify(utf8(checkpointText(name)), signature)).toBe(true);
  });

  it("produces signatures its verifier key accepts", async () => {
    const signed = await signNote({ text: checkpointText(name), signers: [signer()] });
    const opened = signed.ok && (await openNote({ message: utf8(signed.value), verifiers: [matchingVerifier()] }));
    expect(opened && opened.ok).toBe(true);
  });

  it("does not verify a checkpoint whose origin differs from the key name", async () => {
    const signature = await signer().sign(utf8(checkpointText(name)));
    expect(await matchingVerifier().verify(utf8(checkpointText("other.example/log")), signature)).toBe(false);
  });

  it("refuses to sign anything but its own log's checkpoints", async () => {
    await expect(signer().sign(utf8(checkpointText("other.example/log")))).rejects.toThrow(
      "RFC 6962 signers can only sign checkpoints for log.example/2026 without extensions",
    );
  });

  it("does not verify a checkpoint with extension lines", async () => {
    const signature = await signer().sign(utf8(checkpointText(name)));
    expect(await matchingVerifier().verify(utf8(checkpointText(name, ["ext"])), signature)).toBe(false);
  });

  it("refuses a signer name that is not a valid key name", () => {
    expect(createRFC6962Signer({ name: "bad name", privateKey })).toEqual({ ok: false, error: "invalid signer name bad name" });
  });

  it("does not verify a signature timestamped beyond the largest int64, as Go does", async () => {
    const created = createRFC6962Signer({ name, privateKey, clock: () => 2 ** 63 });
    if (!created.ok) {
      throw new Error(created.error);
    }
    const signature = await created.value.sign(utf8(checkpointText(name)));
    expect(await matchingVerifier().verify(utf8(checkpointText(name)), signature)).toBe(false);
  });
});

describe("verifying tree heads signed by an independent RFC 6962 signer (node:crypto)", () => {
  const name = "log.example/2026";
  const root = createHash("sha256").digest();
  const text = `${name}\n5\n${root.toString("base64")}\n`;
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const spki = Uint8Array.from(publicKey.export({ type: "spki", format: "der" }));

  const treeHeadSignature = (timestamp: bigint): Uint8Array => {
    const input = Buffer.alloc(2 + 8 + 8 + 32);
    input.writeUInt8(0, 0);
    input.writeUInt8(1, 1);
    input.writeBigUInt64BE(timestamp, 2);
    input.writeBigUInt64BE(5n, 10);
    root.copy(input, 18);
    const der = sign("sha256", input, { key: privateKey, dsaEncoding: "der" });
    const header = Buffer.alloc(12);
    header.writeBigUInt64BE(timestamp, 0);
    header.writeUInt8(4, 8);
    header.writeUInt8(3, 9);
    header.writeUInt16BE(der.length, 10);
    return Uint8Array.from(Buffer.concat([header, der]));
  };

  const independentVerifier = (): NoteVerifier => {
    const vkey = rfc6962VerifierKey({ logUrl: name, publicKey: spki });
    if (!vkey.ok) {
      throw new Error(vkey.error);
    }
    return verifier(vkey.value);
  };

  it.each([
    ["an ordinary timestamp", 1_794_177_863_000n, true],
    ["the largest int64 timestamp", 2n ** 63n - 1n, true],
    ["a timestamp one past the largest int64", 2n ** 63n, false],
  ])("verifies %s as Go does", async (_, timestamp, accepted) => {
    expect(await independentVerifier().verify(utf8(text), treeHeadSignature(timestamp))).toBe(accepted);
  });
});

describe("signing RFC 6962 tree heads with a key held elsewhere", () => {
  const name = "log.example/2026";
  const timestamp = 1_794_177_863_000;
  const root = createHash("sha256").digest();
  const text = `${name}\n5\n${root.toString("base64")}\n`;
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const spki = Uint8Array.from(publicKey.export({ type: "spki", format: "der" }));
  const signTreeHead = async (input: Uint8Array): Promise<Uint8Array> =>
    Uint8Array.from(sign("sha256", input, { key: privateKey, dsaEncoding: "der" }));
  const externalSigner = () => {
    const created = createRFC6962SignerFrom({ name, publicKeyInfo: spki, signTreeHead, clock: () => timestamp });
    if (!created.ok) {
      throw new Error(created.error);
    }
    return created.value;
  };
  const expectedInput = (): Buffer => {
    const input = Buffer.alloc(2 + 8 + 8 + 32);
    input.writeUInt8(1, 1);
    input.writeBigUInt64BE(BigInt(timestamp), 2);
    input.writeBigUInt64BE(5n, 10);
    root.copy(input, 18);
    return input;
  };

  it("frames the tree-head signature as RFC 6962 does", async () => {
    const signature = Buffer.from(await externalSigner().sign(utf8(text)));
    const der = signature.subarray(12);
    expect([signature.readBigUInt64BE(0), signature.readUInt8(8), signature.readUInt8(9), signature.readUInt16BE(10)]).toEqual([
      BigInt(timestamp),
      4,
      3,
      der.length,
    ]);
    expect(verify("sha256", expectedInput(), { key: publicKey, dsaEncoding: "der" }, der)).toBe(true);
  });

  it("produces signatures its verifier key accepts, under the same key ID", async () => {
    const vkey = rfc6962VerifierKey({ logUrl: name, publicKey: spki });
    if (!vkey.ok) {
      throw new Error(vkey.error);
    }
    const signer = externalSigner();
    expect(await verifier(vkey.value).verify(utf8(text), await signer.sign(utf8(text)))).toBe(true);
    expect(signer.keyId).toBe(verifier(vkey.value).keyId);
  });

  it("refuses to sign anything but its own log's checkpoints", async () => {
    await expect(externalSigner().sign(utf8(text.replace(name, "other.example/log")))).rejects.toEqual(
      new Error("RFC 6962 signers can only sign checkpoints for log.example/2026 without extensions"),
    );
  });

  it("refuses a public key that is not ECDSA P-256", () => {
    const ed25519 = Uint8Array.from(generateKeyPairSync("ed25519").publicKey.export({ type: "spki", format: "der" }));
    expect(createRFC6962SignerFrom({ name, publicKeyInfo: ed25519, signTreeHead })).toEqual({
      ok: false,
      error: "log.example/2026: only ECDSA P-256 RFC 6962 keys are supported",
    });
  });

  it("refuses a signer name that is not a valid key name", () => {
    expect(createRFC6962SignerFrom({ name: "bad name", publicKeyInfo: spki, signTreeHead })).toEqual({
      ok: false,
      error: "invalid signer name bad name",
    });
  });
});
