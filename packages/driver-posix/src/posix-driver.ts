import { mkdir } from "node:fs/promises";
import { sameContent, type IntegrationUpdate, type LogDriver, type TreeState } from "@tessellog/appender";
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
const STALE_INTEGRATION = "tree state changed while integrating: is another writer running?";

export type PosixDriver = LogDriver & {
  readonly close: () => Promise<void>;
};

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
  const [storedBatches, storedTreeState, storedCollected, storedNext] = await Promise.all([
    readBatches(files),
    readTreeState(files),
    readCollectedSize(files),
    readNextIndex(files),
  ]).catch(async (error: unknown) => {
    await lock.release();
    throw error;
  });
  let batches: readonly StoredBatch[] = storedBatches;
  let treeState: TreeState = storedTreeState;
  let collected = storedCollected;
  const lastBatch = storedBatches.at(-1);
  let next = [lastBatch === undefined ? 0n : lastBatch.firstIndex + BigInt(lastBatch.entries.length), storedNext, storedTreeState.size].reduce(
    (highest, candidate) => (candidate > highest ? candidate : highest),
  );
  let closed = false;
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
      next = stored.firstIndex + BigInt(entries.length);
      await writeNextIndex(files, next);
      return stored.firstIndex;
    }),
    readSequenced: async (fromIndex) =>
      batches
        .filter(({ firstIndex, entries }) => firstIndex + BigInt(entries.length) > fromIndex)
        .map(({ firstIndex, entries }) => ({ firstIndex, entries })),
    readTreeState: async () => treeState,
    readTile: (address) => files.read(tilePath(address)),
    readEntryBundle: (address) => files.read(entriesPath(address)),
    writeIntegration: whileOpen(async ({ fromSize, size, rootHash: root, tiles, bundles }: IntegrationUpdate) => {
      if (treeState.size !== fromSize) {
        throw new Error(STALE_INTEGRATION);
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
        throw new Error("the checkpoint changed while publishing: is another writer running?");
      }
      await files.write(CHECKPOINT_PATH, checkpoint);
    }),
    collectGarbage: whileOpen(async (upToSize: bigint) => {
      const filled = tilesFilledBetween({ fromSize: collected, toSize: upToSize });
      await Promise.all(partialPrefixesOf(filled).map((prefix) => files.remove(prefix)));
      const isIntegrated = ({ firstIndex, entries }: SequencedBatch) =>
        firstIndex + BigInt(entries.length) <= upToSize;
      const obsolete = batches.slice(0, -1).filter(isIntegrated);
      await Promise.all(obsolete.map(({ path }) => files.remove(path)));
      batches = batches.filter((batch) => !obsolete.includes(batch));
      collected = upToSize;
      await writeCollectedSize(files, collected);
    }),
    close: async () => {
      closed = true;
      await lock.release();
    },
  };
};
