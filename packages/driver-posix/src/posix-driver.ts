import { mkdir } from "node:fs/promises";
import {
  CheckpointChangedError,
  TreeStateChangedError,
  type IntegrationUpdate,
  type LogDriver,
  type TreeState,
} from "@tessellog/appender/driver";
import { sameContent } from "@tessellog/appender/internal";
import {
  entriesPath as tlogEntriesPath,
  partialPrefixesOf,
  tilePath,
  tilesFilledBetween,
  type BundleAddress,
} from "@tessellog/core";
import { logFiles, settled } from "./files.js";
import { lockDirectory } from "./lock.js";
import { requirePosixFormat } from "./format.js";
import {
  batchEnd,
  readBatches,
  readCollectedSize,
  readNextIndex,
  readTreeState,
  writeBatch,
  writeCollectedSize,
  writeTreeState,
  type StoredBatch,
} from "./state.js";

const CHECKPOINT_PATH = "checkpoint";

export type PosixDriver = LogDriver & {
  readonly close: () => Promise<void>;
};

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
  const lock = await lockDirectory(root, { directory: "log directory", holder: "POSIX driver" });
  const files = logFiles(root);
  await requirePosixFormat(files, { root, kind: "log", path: ".state/format", lock });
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
  const removeIntegratedBatches = async (upToSize: bigint): Promise<void> => {
    const obsolete = batches.slice(0, -1).filter((batch) => batchEnd(batch) <= upToSize);
    await Promise.all(obsolete.map(({ path }) => files.remove(path)));
    batches = batches.filter((batch) => !obsolete.includes(batch));
  };
  const removeFilledPartials = async (upToSize: bigint): Promise<void> => {
    const filled = tilesFilledBetween({ fromSize: await readCollectedSize(files, upToSize), toSize: upToSize });
    await Promise.all(partialPrefixesOf(filled, entriesPath).map((prefix) => files.remove(prefix)));
  };
  return {
    sequence: lock.whileHeld(async (entries: readonly Uint8Array[]) => {
      if (entries.length === 0) {
        return next;
      }
      const stored = await writeBatch(files, { firstIndex: next, entries });
      batches = [...batches, stored];
      next = batchEnd(stored);
      return stored.firstIndex;
    }),
    readSequenced: async (fromIndex) =>
      batches
        .filter((batch) => batchEnd(batch) > fromIndex)
        .map(({ firstIndex, entries }) => ({ firstIndex, entries })),
    readTreeState: async () => treeState,
    readTile: (address) => files.read(tilePath(address)),
    readEntryBundle: (address) => files.read(entriesPath(address)),
    writeIntegration: lock.whileHeld(async ({ fromSize, size, rootHash: root, tiles, bundles }: IntegrationUpdate) => {
      if (treeState.size !== fromSize) {
        throw new TreeStateChangedError();
      }
      await settled([
        ...tiles.map((tile) => files.writeOnce(tilePath(tile), tile.hashes)),
        ...bundles.map((bundle) => files.writeOnce(entriesPath(bundle), bundle.data)),
      ]);
      const integrated = { size, rootHash: root };
      await writeTreeState(files, integrated);
      treeState = integrated;
    }),
    readCheckpoint: () => files.read(CHECKPOINT_PATH),
    writeCheckpoint: lock.whileHeld(async (checkpoint: Uint8Array, replaces: Uint8Array | undefined) => {
      if (!sameContent(await files.read(CHECKPOINT_PATH), replaces)) {
        throw new CheckpointChangedError();
      }
      await files.write(CHECKPOINT_PATH, checkpoint);
    }),
    collectGarbage: lock.whileHeld(async (upToSize: bigint) => {
      await removeIntegratedBatches(upToSize);
      await removeFilledPartials(upToSize);
      await writeCollectedSize(files, upToSize);
    }),
    close: lock.release,
  };
};
