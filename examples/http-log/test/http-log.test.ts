import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import { generateNoteKey, parseSignerKey, parseVerifierKey, type Result } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { startHttpLog, type HttpLog, type HttpLogOptions } from "../src/index.js";

const ORIGIN = "example.com/http-log";

const unwrap = <T>(result: Result<T>): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

const withStorage = async (test: (storageDir: string) => Promise<void>): Promise<void> => {
  const storageDir = await mkdtemp(join(tmpdir(), "tessellog-http-log-"));
  try {
    await test(storageDir);
  } finally {
    await rm(storageDir, { recursive: true, force: true });
  }
};

const logOptions = (storageDir: string, signerKey: string): HttpLogOptions => ({
  storageDir,
  signer: unwrap(parseSignerKey(signerKey)),
  port: 0,
  appender: { checkpointInterval: 50 },
});

const running = async (options: HttpLogOptions, test: (log: HttpLog) => Promise<void>): Promise<void> => {
  const log = await startHttpLog(options);
  try {
    await test(log);
  } finally {
    await log.close();
  }
};

const withLog = (test: (log: HttpLog, verifierKey: string) => Promise<void>): Promise<void> =>
  withStorage(async (storageDir) => {
    const { signerKey, verifierKey } = unwrap(generateNoteKey({ name: ORIGIN }));
    await running(logOptions(storageDir, signerKey), (log) => test(log, verifierKey));
  });

const add = (log: HttpLog, body: string | Uint8Array<ArrayBuffer>): Promise<Response> =>
  fetch(new URL("add", log.url), { method: "POST", body });

const clientFor = (log: HttpLog, verifierKey: string) =>
  createLogClient({
    fetcher: createHttpFetcher({ baseUrl: log.url }),
    origin: ORIGIN,
    logVerifier: unwrap(parseVerifierKey(verifierKey)),
  });

describe("an HTTP log on the POSIX driver", () => {
  it("adds entries and proves each one with a client over HTTP", () =>
    withLog(async (log, verifierKey) => {
      const texts = ["alpha", "bravo", "charlie", "delta"];
      const indices = await Promise.all(texts.map(async (text) => BigInt(await (await add(log, text)).text())));
      const client = clientFor(log, verifierKey);
      const { checkpoint } = unwrap(await client.latestCheckpoint());
      expect(checkpoint.size).toBe(4n);
      const proofs = await Promise.all(
        texts.map((text, i) =>
          client.proveInclusion({ entry: new TextEncoder().encode(text), index: indices[i] ?? -1n, checkpoint }),
        ),
      );
      expect(proofs.filter(({ ok }) => !ok)).toEqual([]);
    }));

  it("keeps the log on disk across restarts", () =>
    withStorage(async (storageDir) => {
      const { signerKey, verifierKey } = unwrap(generateNoteKey({ name: ORIGIN }));
      const options = logOptions(storageDir, signerKey);
      await running(options, async (first) => {
        expect(await (await add(first, "alpha")).text()).toBe("0\n");
      });
      await running(options, async (second) => {
        expect(await (await add(second, "bravo")).text()).toBe("1\n");
        expect(unwrap(await clientFor(second, verifierKey).latestCheckpoint()).checkpoint.size).toBe(2n);
      });
    }));
});
