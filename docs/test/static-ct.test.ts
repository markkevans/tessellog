import { generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { join, normalize } from "node:path";
import { createAppender, createMemoryDriver } from "@tessellog/appender";
import { openCheckpoint, parseRFC6962VerifierKey, rfc6962VerifierKey } from "@tessellog/core";
import { encodeCtSubmission, staticCtLayout, type CtEntry } from "@tessellog/static-ct";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openCtLog } from "../snippets/static-ct/append.js";
import { ctSignerInKms } from "../snippets/static-ct/kms.js";
import { certificatesIn } from "../snippets/static-ct/read.js";
import { kmsKeyWithAlias, useFloci } from "./fixtures/floci.js";
import { inFolder } from "./fixtures/folder.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const LOG_NAME = "ct.example.com/2026h1";

const fill = (byte: number): Uint8Array => new Uint8Array(32).fill(byte);

const CERTIFICATE: CtEntry = {
  timestamp: 1_794_177_863_123n,
  isPrecert: false,
  certificate: new TextEncoder().encode("certificate der bytes"),
  fingerprintsChain: [fill(0xaa)],
};

const PRECERTIFICATE: CtEntry = {
  timestamp: 1_794_177_863_456n,
  isPrecert: true,
  certificate: new TextEncoder().encode("tbs certificate bytes"),
  precertificate: new TextEncoder().encode("precertificate der bytes"),
  issuerKeyHash: fill(0xcc),
  fingerprintsChain: [fill(0xdd)],
};

const p256Key = () => {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const d = privateKey.export({ format: "jwk" }).d ?? "";
  const verifierKey = rfc6962VerifierKey({ logUrl: LOG_NAME, publicKey: new Uint8Array(publicKey.export({ format: "der", type: "spki" })) });
  if (!verifierKey.ok) throw new Error(verifierKey.error);
  return { privateKey: new Uint8Array(Buffer.from(d, "base64url")), verifierKey: verifierKey.value };
};

const serveFiles = async (root: string, test: (url: string) => Promise<void>): Promise<void> => {
  const server = createServer((request, response) => {
    readFile(join(root, normalize(new URL(request.url ?? "/", "http://files/").pathname))).then(
      (body) => response.writeHead(200).end(body),
      () => response.writeHead(404).end(),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  try {
    if (address === null || typeof address === "string") throw new Error("no port");
    await test(`http://127.0.0.1:${address.port}/`);
  } finally {
    server.close();
  }
};

describe("the static CT guide's log", () => {
  it("writes submissions that the reading snippet streams back over HTTP, verified with the log's RFC 6962 key", () =>
    inFolder(async (folder) => {
      const { privateKey, verifierKey } = p256Key();
      const { appender, submit } = await openCtLog(privateKey);
      await Promise.all([submit(CERTIFICATE), submit(PRECERTIFICATE)]);
      await appender.shutdown();
      const printed = vi.spyOn(console, "log").mockImplementation(() => undefined);
      await serveFiles(join(folder, "ct-log"), (url) => certificatesIn(url, verifierKey));
      expect(printed.mock.calls).toEqual([
        [0n, false],
        [1n, true],
      ]);
    }));

  it("refuses to read with a key that didn't sign the log", () =>
    inFolder(async (folder) => {
      const { appender, submit } = await openCtLog(p256Key().privateKey);
      await submit(CERTIFICATE);
      await appender.shutdown();
      await serveFiles(join(folder, "ct-log"), async (url) => {
        await expect(certificatesIn(url, p256Key().verifierKey)).rejects.toEqual(new Error("note has no verifiable signatures"));
      });
    }));
});

describe("the static CT guide's KMS signer", () => {
  it("signs checkpoints that verify with the key's RFC 6962 verifier key", async () => {
    useFloci();
    await kmsKeyWithAlias("alias/ct-2026h1", "ECC_NIST_P256");
    const signer = await ctSignerInKms();
    const appender = createAppender({ driver: createMemoryDriver(), signer, layout: staticCtLayout, batching: { writeAtSize: 1 }, checkpointInterval: 10 });
    try {
      const { index } = await appender.add(encodeCtSubmission(CERTIFICATE));
      const logVerifier = parseRFC6962VerifierKey(signer.verifierKey);
      if (!logVerifier.ok) throw new Error(logVerifier.error);
      const opened = await openCheckpoint({ message: await appender.awaitPublication(index), origin: LOG_NAME, logVerifier: logVerifier.value });
      expect(opened.ok && opened.value.checkpoint.size).toBe(1n);
    } finally {
      await appender.shutdown();
    }
  }, 30_000);
});
