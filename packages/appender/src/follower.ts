import { TILE_WIDTH, TILE_WIDTH_BIGINT } from "@tessellog/core";
import type { AntispamStore } from "./antispam-store.js";
import { bundlesBetween, readBundleEntries } from "./bundling.js";
import type { LogDriver } from "./driver.js";
import type { EntryLayout } from "./layout.js";
import { serialTasks } from "./serial-tasks.js";

export type Follower = {
  readonly schedule: () => void;
  readonly idle: () => Promise<void>;
};

export const noFollower: Follower = {
  schedule: () => undefined,
  idle: async () => undefined,
};

const followBundle = async (
  driver: LogDriver,
  layout: EntryLayout,
  store: AntispamStore,
  bundleIndex: bigint,
  { from, size }: { readonly from: bigint; readonly size: bigint },
): Promise<void> => {
  const width = bundleIndex < size / TILE_WIDTH_BIGINT ? TILE_WIDTH : Number(size % TILE_WIDTH_BIGINT);
  const entries = await readBundleEntries(layout, (address) => driver.readEntryBundle(address), {
    index: bundleIndex,
    width,
  });
  const first = bundleIndex * TILE_WIDTH_BIGINT;
  const followed = entries
    .map((entry, i) => ({ identity: layout.identity(entry), index: first + BigInt(i) }))
    .filter(({ index }) => index >= from);
  await store.record(followed, first + BigInt(entries.length));
};

export const followOutstanding = async (
  driver: LogDriver,
  layout: EntryLayout,
  store: AntispamStore,
): Promise<void> => {
  const from = await store.followedSize();
  const { size } = await driver.readTreeState();
  await bundlesBetween(from, size).reduce<Promise<void>>(async (previous, bundleIndex) => {
    await previous;
    await followBundle(driver, layout, store, bundleIndex, { from, size });
  }, Promise.resolve());
};

export const createFollower = ({
  driver,
  layout,
  store,
  onError,
}: {
  readonly driver: LogDriver;
  readonly layout: EntryLayout;
  readonly store: AntispamStore;
  readonly onError: (error: unknown) => void;
}): Follower => {
  const tasks = serialTasks(onError);
  return {
    schedule: () => {
      tasks.run(() => followOutstanding(driver, layout, store));
    },
    idle: () => tasks.idle(),
  };
};
