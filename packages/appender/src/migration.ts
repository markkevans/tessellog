import { type BundleAddress, failure, type Result, success, TILE_WIDTH } from "@tessellog/core";
import { bundleWidth, equalBytes, messageOf, TILE_WIDTH_BIGINT } from "@tessellog/core/internal";
import type { AntispamStore } from "./antispam-store.js";
import { bundlesBetween, decodeStoredBundle, type BundleReader } from "./bundling.js";
import type { LogDriver } from "./log-driver.js";
import { followOutstanding } from "./follower.js";
import { integrateOutstanding } from "./integrator.js";
import { tlogTilesLayout, type EntryLayout } from "./layout.js";

export type MigrationSource = {
  readonly readEntryBundle: BundleReader;
  readonly sourceSize: bigint;
  readonly sourceRoot: Uint8Array;
};

export type MigrationTarget = {
  readonly migrate: (source: MigrationSource) => Promise<Result<void>>;
};

const sourceEntries = async (
  layout: EntryLayout,
  read: BundleReader,
  address: BundleAddress,
): Promise<readonly Uint8Array[]> => {
  const exact = await read(address);
  if (exact !== undefined) {
    return decodeStoredBundle(layout, address, exact);
  }
  const full = { ...address, width: TILE_WIDTH };
  const wider = await read(full);
  return decodeStoredBundle(layout, wider === undefined ? address : full, wider).slice(0, address.width);
};

const copyBundle = async (
  driver: LogDriver,
  layout: EntryLayout,
  { readEntryBundle, sourceSize }: MigrationSource,
  bundleIndex: bigint,
): Promise<void> => {
  const entries = await sourceEntries(layout, readEntryBundle, { index: bundleIndex, width: bundleWidth(bundleIndex, sourceSize) });
  const { size } = await driver.readTreeState();
  await driver.sequence(entries.slice(Number(size - bundleIndex * TILE_WIDTH_BIGINT)));
  await integrateOutstanding(driver, layout);
};

export const createMigrationTarget = ({
  driver,
  antispam,
  layout = tlogTilesLayout,
}: {
  readonly driver: LogDriver;
  readonly antispam?: AntispamStore;
  readonly layout?: EntryLayout;
}): MigrationTarget => ({
  migrate: (source) =>
    (async (): Promise<Result<void>> => {
      await integrateOutstanding(driver, layout);
      const { size: from } = await driver.readTreeState();
      await bundlesBetween(from, source.sourceSize).reduce<Promise<void>>(async (previous, bundleIndex) => {
        await previous;
        await copyBundle(driver, layout, source, bundleIndex);
      }, Promise.resolve());
      await (antispam === undefined ? Promise.resolve() : followOutstanding(driver, layout, antispam));
      const { size, rootHash } = await driver.readTreeState();
      return size === source.sourceSize && equalBytes(rootHash, source.sourceRoot)
        ? success(undefined)
        : failure(`migrated root does not match the source root at size ${source.sourceSize}`);
    })().catch((error: unknown): Result<void> => (failure(messageOf(error)))),
});
