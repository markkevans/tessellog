import { concatBytes } from "@noble/hashes/utils.js";
import type { SequencedBatch, TreeState } from "@tessellog/appender/driver";
import {
  decodeBatchPayload,
  encodeBatchPayload,
  formatCollectedSize,
  parseCollectedSize,
} from "@tessellog/appender/internal";
import { formatCheckpoint, HASH_BYTES, parseCheckpoint, rootHash } from "@tessellog/core";
import type { LogFiles } from "./files.js";

const SEQUENCED_DIRECTORY = ".state/sequenced";
const TREE_STATE_PATH = ".state/tree";
const GC_STATE_PATH = ".state/gc";
const TREE_STATE_ORIGIN = "tessellog tree state";
const LENGTH_BYTES = 4;
const INDEX_DIGITS = 20;

const BATCH_NAME = /^\d{20}$/;
const NEXT_INDEX_PATH = ".state/next";
const DECIMAL = /^(0|[1-9]\d*)\n?$/;
const BATCH_MAGIC = Uint8Array.of(0x54, 0x4c, 0x42, 0x31);
const HEADER_BYTES = BATCH_MAGIC.length + LENGTH_BYTES + HASH_BYTES;

export type StoredBatch = SequencedBatch & { readonly path: string };

const batchPath = (firstIndex: bigint): string => `${SEQUENCED_DIRECTORY}/${firstIndex.toString().padStart(INDEX_DIGITS, "0")}`;

const hasHeader = (bytes: Uint8Array): boolean => BATCH_MAGIC.every((byte, i) => bytes[i] === byte);

const decodeBatch = (name: string, bytes: Uint8Array): readonly Uint8Array[] => {
  if (!hasHeader(bytes) || bytes.length < HEADER_BYTES) {
    throw new Error(`corrupt sequenced batch ${name}`);
  }
  const count = new DataView(bytes.buffer, bytes.byteOffset).getUint32(BATCH_MAGIC.length);
  const digest = bytes.slice(BATCH_MAGIC.length + LENGTH_BYTES, HEADER_BYTES);
  return decodeBatchPayload(name, bytes.slice(HEADER_BYTES), { count: BigInt(count), digest });
};

export const batchEnd = ({ firstIndex, entries }: SequencedBatch): bigint => firstIndex + BigInt(entries.length);

const encodeNextIndex = (next: bigint): Uint8Array => new TextEncoder().encode(`${next}\n`);

export const writeBatch = async (files: LogFiles, batch: SequencedBatch): Promise<StoredBatch> => {
  const { payload, digest } = encodeBatchPayload(batch.entries);
  const count = new Uint8Array(LENGTH_BYTES);
  new DataView(count.buffer).setUint32(0, batch.entries.length);
  const path = batchPath(batch.firstIndex);
  await files.writeInOrder([
    { path, data: concatBytes(BATCH_MAGIC, count, digest, payload) },
    { path: NEXT_INDEX_PATH, data: encodeNextIndex(batchEnd(batch)) },
  ]);
  return { ...batch, path };
};

const readBatch = async (files: LogFiles, name: string): Promise<StoredBatch> => {
  if (!BATCH_NAME.test(name)) {
    throw new Error(`unexpected file ${name} in ${SEQUENCED_DIRECTORY}`);
  }
  const path = `${SEQUENCED_DIRECTORY}/${name}`;
  return { firstIndex: BigInt(name), entries: decodeBatch(name, await files.readExisting(path)), path };
};

export const readBatches = async (files: LogFiles): Promise<readonly StoredBatch[]> =>
  Promise.all(
    (await files.list(SEQUENCED_DIRECTORY)).filter((name) => !name.startsWith(".")).map((name) => readBatch(files, name)),
  );

export const readNextIndex = async (files: LogFiles): Promise<bigint> => {
  const stored = await files.read(NEXT_INDEX_PATH);
  if (stored === undefined) {
    return 0n;
  }
  const text = new TextDecoder().decode(stored);
  if (!DECIMAL.test(text)) {
    throw new Error(`corrupt ${NEXT_INDEX_PATH}`);
  }
  return BigInt(text.trim());
};

export const writeTreeState = (files: LogFiles, { size, rootHash: root }: TreeState): Promise<void> =>
  files.write(
    TREE_STATE_PATH,
    new TextEncoder().encode(
      formatCheckpoint({ origin: TREE_STATE_ORIGIN, size, rootHash: root, extensions: [] }),
    ),
  );

export const readTreeState = async (files: LogFiles): Promise<TreeState> => {
  const stored = await files.read(TREE_STATE_PATH);
  if (stored === undefined) {
    return { size: 0n, rootHash: rootHash([]) };
  }
  const parsed = parseCheckpoint(new TextDecoder().decode(stored));
  if (!parsed.ok || parsed.value.origin !== TREE_STATE_ORIGIN) {
    throw new Error(`corrupt tree state: ${parsed.ok ? "unexpected origin" : parsed.error}`);
  }
  return { size: parsed.value.size, rootHash: parsed.value.rootHash };
};

export const readCollectedSize = async (files: LogFiles, upToSize: bigint): Promise<bigint> =>
  parseCollectedSize(await files.read(GC_STATE_PATH), upToSize);

export const writeCollectedSize = (files: LogFiles, size: bigint): Promise<void> =>
  files.write(GC_STATE_PATH, formatCollectedSize(size));
