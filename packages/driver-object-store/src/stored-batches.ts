import type { SequencedBatch } from "@tessellog/appender/driver";
import { decodeBatchPayload, encodeBatchPayload, type ObjectStore } from "@tessellog/appender/internal";
import { fromHex, toHex } from "@tessellog/core";

export type StoredBatch = {
  readonly firstIndex: bigint;
  readonly key: string;
  readonly count: bigint;
  readonly hash: string;
};

export const storeBatchPayload = async (
  payloads: ObjectStore,
  entries: readonly Uint8Array[],
): Promise<{ readonly key: string; readonly hash: string }> => {
  const key = `.state/sequenced/${crypto.randomUUID()}`;
  const { payload, digest } = encodeBatchPayload(entries);
  await payloads.put(key, payload);
  return { key, hash: toHex(digest) };
};

export const readStoredBatch = async (payloads: ObjectStore, { firstIndex, key, count, hash }: StoredBatch): Promise<SequencedBatch> => {
  const stored = await payloads.get(key);
  if (stored === undefined) {
    throw new Error(`missing sequenced batch ${key}`);
  }
  const digest = fromHex(hash);
  if (!digest.ok) {
    throw new Error(`corrupt sequenced batch ${key}: its recorded hash isn't hex`);
  }
  return { firstIndex, entries: decodeBatchPayload(key, stored, { count, digest: digest.value }) };
};
