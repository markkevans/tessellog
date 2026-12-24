import type { Coordinator, Lease, LogDriver, ObjectStore } from "@tessellog/appender";
import {
  entriesPath as tlogEntriesPath,
  partialPathsOf,
  tilePath,
  tilesFilledBetween,
  type BundleAddress,
} from "@tessellog/core";

const CHECKPOINT_KEY = "checkpoint";
const GC_STATE_KEY = ".state/gc";

export type EntriesPath = (address: BundleAddress) => string;

export const createObjectStoreDriver = ({
  objects,
  coordinator,
  entriesPath = tlogEntriesPath,
}: {
  readonly objects: ObjectStore;
  readonly coordinator: Coordinator;
  readonly entriesPath?: EntriesPath | undefined;
}): LogDriver => ({
  sequence: (entries) => coordinator.sequence(entries),
  readSequenced: (fromIndex) => coordinator.readSequenced(fromIndex),
  readTreeState: () => coordinator.readTreeState(),
  readTile: (address) => objects.get(tilePath(address)),
  readEntryBundle: (address) => objects.get(entriesPath(address)),
  writeIntegration: async ({ fromSize, size, rootHash, tiles, bundles }) => {
    await Promise.all([
      ...tiles.map((tile) => objects.put(tilePath(tile), tile.hashes)),
      ...bundles.map((bundle) => objects.put(entriesPath(bundle), bundle.data)),
    ]);
    if (!(await coordinator.advanceTreeState(fromSize, { size, rootHash }))) {
      throw new Error("tree state changed while integrating: is another writer running?");
    }
  },
  readCheckpoint: () => objects.get(CHECKPOINT_KEY),
  writeCheckpoint: async (checkpoint, replaces) => {
    if (!(await objects.replace(CHECKPOINT_KEY, checkpoint, replaces))) {
      throw new Error("the checkpoint changed while publishing: is another writer running?");
    }
  },
  collectGarbage: async (upToSize) => {
    const stored = await objects.get(GC_STATE_KEY);
    const collected = BigInt(stored === undefined ? "0" : new TextDecoder().decode(stored));
    await objects.deleteMany(partialPathsOf(tilesFilledBetween({ fromSize: collected, toSize: upToSize })));
    await coordinator.forgetSequencedBefore(upToSize);
    await objects.put(GC_STATE_KEY, new TextEncoder().encode(upToSize.toString()));
  },
});

export type LeasedDriver = LogDriver & {
  readonly close: () => Promise<void>;
};

export const createLeasedDriver = ({
  objects,
  coordinator,
  lease,
  entriesPath,
}: {
  readonly objects: ObjectStore;
  readonly coordinator: Coordinator;
  readonly lease: Lease;
  readonly entriesPath?: EntriesPath | undefined;
}): LeasedDriver => {
  const driver = createObjectStoreDriver({ objects, coordinator, entriesPath });
  return {
    ...driver,
    writeIntegration: async (update) => {
      await lease.renew();
      await driver.writeIntegration(update);
    },
    close: () => lease.release(),
  };
};
