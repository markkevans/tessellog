import { concatBytes } from "@noble/hashes/utils.js";
import type { TreeState } from "@tessellog/appender";
import { sha256 } from "@noble/hashes/sha2.js";
import { formatCheckpoint, parseCheckpoint, rootHash, splitLengthPrefixed, toHex } from "@tessellog/core";
import type { LogFiles } from "./files.js";

const SEQUENCED_DIRECTORY = ".state/sequenced";
const TREE_STATE_PATH = ".state/tree";
const GC_STATE_PATH = ".state/gc";
const TREE_STATE_ORIGIN = "tessellog tree state";
const LENGTH_BYTES = 4;
const INDEX_DIGITS = 20;

import type { SequencedBatch } from "@tessellog/appender";

export type { SequencedBatch };

const lengthPrefixed = (entry: Uint8Array): Uint8Array => {
  const length = new Uint8Array(LENGTH_BYTES);
  new DataView(length.buffer).setUint32(0, entry.length);
  return concatBytes(length, entry);
};

const BATCH_NAME = /^\d{20}$/;
const NEXT_INDEX_PATH = ".state/next";
const DECIMAL = /^(0|[1-9]\d*)\n?$/;
const BATCH_MAGIC = Uint8Array.of(0x54, 0x4c, 0x42, 0x31);
const HEADER_BYTES = BATCH_MAGIC.length + LENGTH_BYTES + 32;

export type StoredBatch = SequencedBatch & { readonly path: string };

const batchPath = (firstIndex: bigint): string => `${SEQUENCED_DIRECTORY}/${firstIndex.toString().padStart(INDEX_DIGITS, "0")}`;

const decodeEntries = (name: string, bytes: Uint8Array): readonly Uint8Array[] => {
  const entries = splitLengthPrefixed(bytes, LENGTH_BYTES);
  if (!entries.ok || entries.value.length === 0) {
    throw new Error(`corrupt sequenced batch ${name}`);
  }
  return entries.value;
};

const hasHeader = (bytes: Uint8Array): boolean => BATCH_MAGIC.every((byte, i) => bytes[i] === byte);

const decodeBatch = (name: string, bytes: Uint8Array): readonly Uint8Array[] => {
  if (!hasHeader(bytes)) {
    return decodeEntries(name, bytes);
  }
  if (bytes.length < HEADER_BYTES) {
    throw new Error(`corrupt sequenced batch ${name}`);
  }
  const payload = bytes.slice(HEADER_BYTES);
  const count = new DataView(bytes.buffer, bytes.byteOffset).getUint32(BATCH_MAGIC.length);
  const hash = toHex(bytes.slice(BATCH_MAGIC.length + LENGTH_BYTES, HEADER_BYTES));
  const entries = decodeEntries(name, payload);
  if (entries.length !== count || toHex(sha256(payload)) !== hash) {
    throw new Error(`corrupt sequenced batch ${name}: its entries don't match what was sequenced`);
  }
  return entries;
};

export const writeBatch = async (files: LogFiles, batch: SequencedBatch): Promise<StoredBatch> => {
  const payload = concatBytes(...batch.entries.map(lengthPrefixed));
  const count = new Uint8Array(LENGTH_BYTES);
  new DataView(count.buffer).setUint32(0, batch.entries.length);
  const path = batchPath(batch.firstIndex);
  await files.write(path, concatBytes(BATCH_MAGIC, count, sha256(payload), payload));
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

export const writeNextIndex = (files: LogFiles, next: bigint): Promise<void> =>
  files.write(NEXT_INDEX_PATH, new TextEncoder().encode(`${next}\n`));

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

const RESTORE_GC_STATE = "restore it, or delete it to collect partial tiles from the start";

export const readCollectedSize = async (files: LogFiles, upToSize: bigint): Promise<bigint> => {
  const stored = await files.read(GC_STATE_PATH);
  if (stored === undefined) {
    return 0n;
  }
  const text = new TextDecoder().decode(stored);
  if (!DECIMAL.test(text)) {
    throw new Error(`corrupt ${GC_STATE_PATH}: ${RESTORE_GC_STATE}`);
  }
  const collected = BigInt(text.trim());
  if (collected > upToSize) {
    throw new Error(`${GC_STATE_PATH} says ${collected} entries were collected, more than the ${upToSize} being collected now: ${RESTORE_GC_STATE}`);
  }
  return collected;
};

export const writeCollectedSize = (files: LogFiles, size: bigint): Promise<void> =>
  files.write(GC_STATE_PATH, new TextEncoder().encode(`${size}\n`));
