import { LeaseLostError, sameContent, type Coordinator, type Lease, type LogDriver, type ObjectStore } from "@tessellog/appender";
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

const DECIMAL = /^(0|[1-9][0-9]*)$/;
const RESTORE_GC_STATE = "restore it, or delete it to collect partial tiles from the start";

const collectedSize = (stored: Uint8Array | undefined, upToSize: bigint): bigint => {
  if (stored === undefined) {
    return 0n;
  }
  const text = new TextDecoder().decode(stored);
  if (!DECIMAL.test(text)) {
    throw new Error(`corrupt ${GC_STATE_KEY}: ${RESTORE_GC_STATE}`);
  }
  const collected = BigInt(text);
  if (collected > upToSize) {
    throw new Error(`${GC_STATE_KEY} says ${collected} entries were collected, more than the ${upToSize} being collected now: ${RESTORE_GC_STATE}`);
  }
  return collected;
};

const writeOnce = async (objects: ObjectStore, key: string, data: Uint8Array): Promise<void> => {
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
    await coordinator.forgetSequencedBefore(upToSize);
    const collected = collectedSize(await objects.get(GC_STATE_KEY), upToSize);
    await objects.deleteMany(keepPartialTiles ? [] : partialPathsOf(tilesFilledBetween({ fromSize: collected, toSize: upToSize }), entriesPath));
    await objects.put(GC_STATE_KEY, new TextEncoder().encode(upToSize.toString()));
  },
});

export type LeasedDriver = LogDriver & {
  readonly close: () => Promise<void>;
};

const lostLease = (cause: unknown): Error => new Error("lost the single-writer lease", { cause });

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
  let lost: { readonly cause: unknown } | undefined;
  let closed = false;
  let renewedAt = clock();
  const renew = async (): Promise<void> => {
    await lease.renew().catch((cause: unknown) => {
      if (cause instanceof LeaseLostError) {
        lost = { cause };
        clearInterval(timer);
        throw lostLease(cause);
      }
      throw cause;
    });
    renewedAt = clock();
  };
  const timer = setInterval(() => {
    renew().catch((error: unknown) => {
      if (lost === undefined) {
        onError(error);
      }
    });
  }, leaseDuration / 3);
  const whileHeld =
    <A extends unknown[], R>(write: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      if (closed) {
        throw new Error("the driver is closed");
      }
      if (lost === undefined && clock() - renewedAt >= leaseDuration) {
        lost = { cause: new Error(`no renewal has succeeded for ${leaseDuration} ms, so the lease may have expired`) };
        clearInterval(timer);
      }
      if (lost !== undefined) {
        throw lostLease(lost.cause);
      }
      return write(...args);
    };
  return {
    ...driver,
    sequence: whileHeld((entries: readonly Uint8Array[]) => driver.sequence(entries)),
    writeIntegration: whileHeld(async (update) => {
      await renew();
      await driver.writeIntegration(update);
    }),
    writeCheckpoint: whileHeld((checkpoint: Uint8Array, replaces: Uint8Array | undefined) => driver.writeCheckpoint(checkpoint, replaces)),
    collectGarbage: whileHeld((upToSize: bigint) => driver.collectGarbage(upToSize)),
    close: async () => {
      closed = true;
      clearInterval(timer);
      await lease.release();
    },
  };
};
