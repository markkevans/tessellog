import { CheckpointChangedError, TreeStateChangedError, type LogDriver } from "@tessellog/appender/driver";
import {
  formatCollectedSize,
  parseCollectedSize,
  sameContent,
  type Coordinator,
  type Lease,
  type ObjectStore,
} from "@tessellog/appender/internal";
import {
  entriesPath as tlogEntriesPath,
  partialPathsOf,
  tilePath,
  tilesFilledBetween,
  type BundleAddress,
} from "@tessellog/core";
import { startLeaseKeeper } from "./lease-keeper.js";

const CHECKPOINT_KEY = "checkpoint";
const GC_STATE_KEY = ".state/gc";

export type EntriesPath = (address: BundleAddress) => string;

export const writeOnce = async (objects: ObjectStore, key: string, data: Uint8Array): Promise<void> => {
  const created = await objects.create(key, data).catch(async (error: unknown) => {
    if (sameContent(await objects.get(key), data)) {
      return true;
    }
    throw error;
  });
  if (!created && !sameContent(await objects.get(key), data)) {
    throw new Error(`refusing to replace ${key}, which already holds different content`);
  }
};

export const createObjectStoreDriver = ({
  objects,
  coordinator,
  entriesPath = tlogEntriesPath,
  keepPartialTiles = false,
}: {
  readonly objects: ObjectStore;
  readonly coordinator: Coordinator;
  readonly entriesPath?: EntriesPath | undefined;
  readonly keepPartialTiles?: boolean | undefined;
}): LogDriver => ({
  sequence: (entries) => coordinator.sequence(entries),
  readSequenced: (fromIndex) => coordinator.readSequenced(fromIndex),
  readTreeState: () => coordinator.readTreeState(),
  readTile: (address) => objects.get(tilePath(address)),
  readEntryBundle: (address) => objects.get(entriesPath(address)),
  writeIntegration: async ({ fromSize, size, rootHash, tiles, bundles }) => {
    await Promise.all([
      ...tiles.map((tile) => writeOnce(objects, tilePath(tile), tile.hashes)),
      ...bundles.map((bundle) => writeOnce(objects, entriesPath(bundle), bundle.data)),
    ]);
    if (!(await coordinator.advanceTreeState(fromSize, { size, rootHash }))) {
      throw new TreeStateChangedError();
    }
  },
  readCheckpoint: () => objects.get(CHECKPOINT_KEY),
  writeCheckpoint: async (checkpoint, replaces) => {
    if (!(await objects.replace(CHECKPOINT_KEY, checkpoint, replaces))) {
      throw new CheckpointChangedError();
    }
  },
  collectGarbage: async (upToSize) => {
    await coordinator.forgetSequencedBefore(upToSize);
    const collected = parseCollectedSize(await objects.get(GC_STATE_KEY), upToSize);
    await objects.deleteMany(keepPartialTiles ? [] : partialPathsOf(tilesFilledBetween({ fromSize: collected, toSize: upToSize }), entriesPath));
    await objects.put(GC_STATE_KEY, formatCollectedSize(upToSize));
  },
});

export type LeasedDriver = LogDriver & {
  readonly close: () => Promise<void>;
};

export const DEFAULT_LEASE_DURATION_MS = 60_000;

const logToConsole = (error: unknown): void => {
  console.error("tessellog lease renewal failed", error);
};

export const createLeasedDriver = ({
  objects,
  coordinator,
  lease,
  leaseDuration,
  clock = Date.now,
  onError = logToConsole,
  entriesPath,
  keepPartialTiles,
}: {
  readonly objects: ObjectStore;
  readonly coordinator: Coordinator;
  readonly lease: Lease;
  readonly leaseDuration: number;
  readonly clock?: () => number;
  readonly onError?: ((error: unknown) => void) | undefined;
  readonly entriesPath?: EntriesPath | undefined;
  readonly keepPartialTiles?: boolean | undefined;
}): LeasedDriver => {
  const driver = createObjectStoreDriver({ objects, coordinator, entriesPath, keepPartialTiles });
  const keeper = startLeaseKeeper({ lease, leaseDuration, clock, onError });
  let closed = false;
  const whileHeld =
    <A extends unknown[], R>(write: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      if (closed) {
        throw new Error("the driver is closed");
      }
      keeper.assertHeld();
      return write(...args);
    };
  return {
    ...driver,
    sequence: whileHeld((entries: readonly Uint8Array[]) => driver.sequence(entries)),
    writeIntegration: whileHeld(async (update) => {
      await keeper.renew();
      await driver.writeIntegration(update);
    }),
    writeCheckpoint: whileHeld((checkpoint: Uint8Array, replaces: Uint8Array | undefined) => driver.writeCheckpoint(checkpoint, replaces)),
    collectGarbage: whileHeld((upToSize: bigint) => driver.collectGarbage(upToSize)),
    close: async () => {
      closed = true;
      await keeper.release();
    },
  };
};
