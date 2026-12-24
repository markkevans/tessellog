import { integrate, rootFromTiles, toHex } from "@tessellog/core";
import { bundleEntries } from "./bundling.js";
import type { LogDriver, SequencedBatch } from "./driver.js";
import type { EntryLayout } from "./layout.js";
import { serialTasks } from "./serial-tasks.js";
import { requireTile } from "./tile-reading.js";

const contiguousFrom = (fromSize: bigint, batches: readonly SequencedBatch[]): readonly Uint8Array[] => {
  const indexed = batches
    .flatMap(({ firstIndex, entries }) => entries.map((entry, i) => ({ index: firstIndex + BigInt(i), entry })))
    .filter(({ index }) => index >= fromSize);
  const gap = indexed.findIndex(({ index }, i) => index !== fromSize + BigInt(i));
  const found = indexed[gap];
  if (found !== undefined) {
    throw new Error(`sequenced entries are missing from index ${fromSize + BigInt(gap)}: the next stored entry is at index ${found.index}`);
  }
  return indexed.map(({ entry }) => entry);
};

export const integrateOutstanding = async (driver: LogDriver, layout: EntryLayout): Promise<bigint> => {
  const { size: fromSize, rootHash: recordedRoot } = await driver.readTreeState();
  const entries = contiguousFrom(fromSize, await driver.readSequenced(fromSize));
  if (entries.length === 0) {
    return 0n;
  }
  if (toHex(await rootFromTiles({ treeSize: fromSize, readTile: requireTile(driver) })) !== toHex(recordedRoot)) {
    throw new Error(`the stored tiles don't reproduce the tree's recorded root at size ${fromSize}: has storage been altered?`);
  }
  const { size, rootHash, tiles } = await integrate({
    fromSize,
    leafHashes: entries.map((entry, i) => layout.leafHash(entry, fromSize + BigInt(i))),
    readTile: requireTile(driver),
  });
  const bundles = await bundleEntries({
    layout,
    fromSize,
    entries,
    readBundle: (address) => driver.readEntryBundle(address),
  });
  await driver.writeIntegration({ fromSize, size, rootHash, tiles, bundles });
  return size - fromSize;
};

export type Integrator = {
  readonly schedule: () => void;
  readonly idle: () => Promise<void>;
};

export const createIntegrator = ({
  driver,
  layout,
  onError,
  onIntegrated,
  checkBeforeStarting,
}: {
  readonly driver: LogDriver;
  readonly layout: EntryLayout;
  readonly onError: (error: unknown) => void;
  readonly onIntegrated: (count: bigint) => void;
  readonly checkBeforeStarting: () => Promise<void>;
}): Integrator => {
  const tasks = serialTasks(onError);
  let started = false;
  return {
    schedule: () => {
      tasks.run(async () => {
        if (!started) {
          await checkBeforeStarting();
          started = true;
        }
        onIntegrated(await integrateOutstanding(driver, layout));
      });
    },
    idle: () => tasks.idle(),
  };
};
