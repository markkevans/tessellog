import { mkdir } from "node:fs/promises";
import { concatBytes } from "@noble/hashes/utils.js";
import { HASH_BYTES } from "@tessellog/core";
import type { WitnessedCheckpoint, WitnessStore } from "@tessellog/witness";
import { logFiles, originDirectory, serialQueue } from "./files.js";
import { requirePosixFormat } from "./format.js";
import { lockDirectory } from "./lock.js";

const CHECKPOINTS_DIRECTORY = "checkpoints";
const SIZE_BYTES = 8;
const HEADER_BYTES = SIZE_BYTES + HASH_BYTES;

export type PosixWitnessStore = WitnessStore & {
  readonly close: () => Promise<void>;
};

const recordPath = (origin: string): string => `${CHECKPOINTS_DIRECTORY}/${originDirectory(origin)}`;

const encodeRecord = (origin: string, { size, rootHash }: WitnessedCheckpoint): Uint8Array => {
  const sizeBytes = new Uint8Array(SIZE_BYTES);
  new DataView(sizeBytes.buffer).setBigUint64(0, size);
  return concatBytes(sizeBytes, rootHash, new TextEncoder().encode(origin));
};

const decodeRecord = (origin: string, bytes: Uint8Array): WitnessedCheckpoint => {
  if (bytes.length < HEADER_BYTES || new TextDecoder().decode(bytes.slice(HEADER_BYTES)) !== origin) {
    throw new Error(`corrupt witness record for ${origin}`);
  }
  return {
    size: new DataView(bytes.buffer, bytes.byteOffset).getBigUint64(0),
    rootHash: bytes.slice(SIZE_BYTES, HEADER_BYTES),
  };
};

export const openPosixWitnessStore = async ({ root }: { readonly root: string }): Promise<PosixWitnessStore> => {
  await mkdir(root, { recursive: true });
  const lock = await lockDirectory(root, { directory: "witness directory", holder: "POSIX witness store" });
  const files = logFiles(root);
  await requirePosixFormat(files, { root, kind: "witness", path: "format", lock });
  const serially = serialQueue();
  const latest = async (origin: string): Promise<WitnessedCheckpoint | undefined> => {
    const stored = await files.read(recordPath(origin));
    return stored === undefined ? undefined : decodeRecord(origin, stored);
  };
  return {
    latest,
    advance: lock.whileHeld((origin: string, expectedSize: bigint, next: WitnessedCheckpoint) =>
      serially(async () => {
        const current = await latest(origin);
        if ((current?.size ?? 0n) !== expectedSize) {
          return false;
        }
        await files.write(recordPath(origin), encodeRecord(origin, next));
        return true;
      }),
    ),
    close: lock.release,
  };
};
