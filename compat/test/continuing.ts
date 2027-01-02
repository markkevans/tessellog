import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createAppender } from "@tessellog/appender";
import type { AntispamStore, LogDriver } from "@tessellog/appender/driver";
import { createLogClient, createMemoryCheckpointStore, type LogFetcher } from "@tessellog/client";
import { signerFromKey, verifierFromKey } from "@tessellog/core";
import { vi, expect } from "vitest";
import { entry, SEQUENCED, SIGNER_KEY, VERIFIER_KEY } from "../writers/log.js";

const FIXTURE_CHECKPOINT = fileURLToPath(new URL("../format-1/posix/log/checkpoint", import.meta.url));

export const continueLog = async (driver: LogDriver, added: number): Promise<void> => {
  const appender = createAppender({ driver, signer: signerFromKey(SIGNER_KEY), batching: { writeAtSize: 1 }, checkpointInterval: 10 });
  try {
    await appender.awaitPublication(BigInt(SEQUENCED - 1));
    await Promise.all(Array.from({ length: added }, (_, i) => appender.add(entry(SEQUENCED + i))));
    await appender.awaitPublication(BigInt(SEQUENCED + added - 1));
  } finally {
    await appender.shutdown();
  }
};

export const streamedEntries = async (fetcher: LogFetcher): Promise<readonly string[]> => {
  const client = createLogClient({
    fetcher,
    logVerifier: verifierFromKey(VERIFIER_KEY),
    trustStore: createMemoryCheckpointStore(await readFile(FIXTURE_CHECKPOINT, "utf8")),
  });
  const latest = await client.latestCheckpoint();
  if (!latest.ok) throw new Error(latest.error);
  const checked = await client.checkLog();
  if (!checked.ok) throw new Error(checked.error);
  const streamed: string[] = [];
  for await (const item of client.entries({ checkpoint: latest.value.checkpoint })) {
    if (!item.ok) throw new Error(item.error);
    streamed.push(new TextDecoder().decode(item.value.entry));
  }
  return streamed;
};

export const expectedEntries = (size: number): readonly string[] => Array.from({ length: size }, (_, i) => new TextDecoder().decode(entry(i)));

const sha256 = (data: Uint8Array): Uint8Array => new Uint8Array(createHash("sha256").update(data).digest());

export const recognisesAndFollows = async (driver: LogDriver, store: AntispamStore): Promise<void> => {
  const appender = createAppender({ driver, signer: signerFromKey(SIGNER_KEY), batching: { writeAtSize: 1 }, checkpointInterval: 10, antispam: { store } });
  try {
    expect(await appender.add(entry(5))).toEqual({ index: 5n, isDup: true });
    await vi.waitFor(async () => expect(await store.lookup(sha256(entry(SEQUENCED - 1)))).toBe(BigInt(SEQUENCED - 1)), { timeout: 10_000 });
  } finally {
    await appender.shutdown();
  }
};
