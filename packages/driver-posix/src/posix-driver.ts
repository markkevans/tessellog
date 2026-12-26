import { mkdir } from "node:fs/promises";
import { CheckpointChangedError, sameContent, TreeStateChangedError, type IntegrationUpdate, type LogDriver, type TreeState } from "@tessellog/appender";
import {
  entriesPath as tlogEntriesPath,
  partialPrefixesOf,
  tilePath,
  tilesFilledBetween,
  type BundleAddress,
} from "@tessellog/core";
import { logFiles } from "./files.js";
import { lockDirectory } from "./lock.js";
import {
  readBatches,
  readCollectedSize,
  readNextIndex,
  readTreeState,
  writeBatch,
  writeCollectedSize,
  writeNextIndex,
  writeTreeState,
  type SequencedBatch,
  type StoredBatch,
} from "./state.js";

const CHECKPOINT_PATH = "checkpoint";

export type PosixDriver = LogDriver & {
  readonly close: () => Promise<void>;
};

const batchEnd = ({ firstIndex, entries }: SequencedBatch): bigint => firstIndex + BigInt(entries.length);

const highest = (values: readonly bigint[]): bigint => values.reduce((top, value) => (value > top ? value : top), 0n);

const resumedNextIndex = (batches: readonly StoredBatch[], treeState: TreeState, storedNext: bigint): bigint =>
  highest([...batches.map(batchEnd), storedNext, treeState.size]);

export const openPosixDriver = async ({
  root,
  entriesPath = tlogEntriesPath,
}: {
  readonly root: string;
  readonly entriesPath?: (address: BundleAddress) => string;
}): Promise<PosixDriver> => {
  await mkdir(root, { recursive: true });
  const lock = await lockDirectory(root);
  const files = logFiles(root);
  const [storedBatches, storedTreeState, storedNext] = await Promise.all([
    readBatches(files),
    readTreeState(files),
    readNextIndex(files),
  ]).catch(async (error: unknown) => {
    await lock.release();
    throw error;
  });
  let batches: readonly StoredBatch[] = storedBatches;
  let treeState: TreeState = storedTreeState;
  let next = resumedNextIndex(storedBatches, storedTreeState, storedNext);
  let closed = false;
  const removeIntegratedBatches = async (upToSize: bigint): Promise<void> => {
    const obsolete = batches.slice(0, -1).filter((batch) => batchEnd(batch) <= upToSize);
    await Promise.all(obsolete.map(({ path }) => files.remove(path)));
    batches = batches.filter((batch) => !obsolete.includes(batch));
  };
  const removeFilledPartials = async (upToSize: bigint): Promise<void> => {
    const filled = tilesFilledBetween({ fromSize: await readCollectedSize(files, upToSize), toSize: upToSize });
    await Promise.all(partialPrefixesOf(filled, entriesPath).map((prefix) => files.remove(prefix)));
  };
  const whileOpen =
    <A extends unknown[], R>(write: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      if (closed) {
        throw new Error("the POSIX driver is closed");
      }
      return write(...args);
    };
  return {
    sequence: whileOpen(async (entries: readonly Uint8Array[]) => {
      if (entries.length === 0) {
        return next;
      }
      const stored = await writeBatch(files, { firstIndex: next, entries });
      batches = [...batches, stored];
      next = batchEnd(stored);
      await writeNextIndex(files, next);
      return stored.firstIndex;
    }),
    readSequenced: async (fromIndex) =>
      batches
        .filter((batch) => batchEnd(batch) > fromIndex)
        .map(({ firstIndex, entries }) => ({ firstIndex, entries })),
    readTreeState: async () => treeState,
    readTile: (address) => files.read(tilePath(address)),
    readEntryBundle: (address) => files.read(entriesPath(address)),
    writeIntegration: whileOpen(async ({ fromSize, size, rootHash: root, tiles, bundles }: IntegrationUpdate) => {
      if (treeState.size !== fromSize) {
        throw new TreeStateChangedError();
      }
      await Promise.all([
        ...tiles.map((tile) => files.writeOnce(tilePath(tile), tile.hashes)),
        ...bundles.map((bundle) => files.writeOnce(entriesPath(bundle), bundle.data)),
      ]);
      const integrated = { size, rootHash: root };
      await writeTreeState(files, integrated);
      treeState = integrated;
    }),
    readCheckpoint: () => files.read(CHECKPOINT_PATH),
    writeCheckpoint: whileOpen(async (checkpoint: Uint8Array, replaces: Uint8Array | undefined) => {
      if (!sameContent(await files.read(CHECKPOINT_PATH), replaces)) {
        throw new CheckpointChangedError();
      }
      await files.write(CHECKPOINT_PATH, checkpoint);
    }),
    collectGarbage: whileOpen(async (upToSize: bigint) => {
      await removeIntegratedBatches(upToSize);
      await removeFilledPartials(upToSize);
      await writeCollectedSize(files, upToSize);
    }),
    close: async () => {
      closed = true;
      await lock.release();
    },
  };
};
