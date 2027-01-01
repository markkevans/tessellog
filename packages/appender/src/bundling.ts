import { concatBytes } from "@noble/hashes/utils.js";
import { HASH_BYTES, TILE_WIDTH, type TileReader } from "@tessellog/core";
import { equalBytes, TILE_WIDTH_BIGINT } from "@tessellog/core/internal";
import type { BundleAddress, EntryBundle } from "./log-driver.js";
import type { EntryLayout } from "./layout.js";

export type BundleReader = (address: BundleAddress) => Promise<Uint8Array | undefined>;

export const decodeStoredBundle = (
  layout: EntryLayout,
  address: BundleAddress,
  stored: Uint8Array | undefined,
): readonly Uint8Array[] => {
  if (stored === undefined) {
    throw new Error(`missing entry bundle ${layout.entriesPath(address)}`);
  }
  const decoded = layout.decodeBundle(stored, address.index * TILE_WIDTH_BIGINT);
  if (!decoded.ok) {
    throw new Error(`corrupt entry bundle ${layout.entriesPath(address)}: ${decoded.error}`);
  }
  if (decoded.value.length !== address.width) {
    throw new Error(
      `the stored entry bundle ${layout.entriesPath(address)} holds ${decoded.value.length} entries, not ${address.width}: has storage been altered?`,
    );
  }
  return decoded.value;
};

export const readBundleEntries = async (
  layout: EntryLayout,
  readBundle: BundleReader,
  address: BundleAddress,
): Promise<readonly Uint8Array[]> => decodeStoredBundle(layout, address, await readBundle(address));

const readPartialBundle = async (
  layout: EntryLayout,
  fromSize: bigint,
  readBundle: BundleReader,
  readTile: TileReader,
): Promise<readonly Uint8Array[]> => {
  const address = { index: fromSize / TILE_WIDTH_BIGINT, width: Number(fromSize % TILE_WIDTH_BIGINT) };
  if (address.width === 0) {
    return [];
  }
  const entries = await readBundleEntries(layout, readBundle, address);
  const tile = await readTile({ level: 0, ...address });
  const first = address.index * TILE_WIDTH_BIGINT;
  const matches = entries.every(
    (entry, i) => equalBytes(layout.leafHash(entry, first + BigInt(i)), tile.slice(i * HASH_BYTES, (i + 1) * HASH_BYTES)),
  );
  if (!matches) {
    throw new Error(`the stored entry bundle ${layout.entriesPath(address)} doesn't match its tile: has storage been altered?`);
  }
  return entries;
};

export const bundleEntries = async ({
  layout,
  fromSize,
  entries,
  readBundle,
  readTile,
}: {
  readonly layout: EntryLayout;
  readonly fromSize: bigint;
  readonly entries: readonly Uint8Array[];
  readonly readBundle: BundleReader;
  readonly readTile: TileReader;
}): Promise<readonly EntryBundle[]> => {
  const combined = [...(await readPartialBundle(layout, fromSize, readBundle, readTile)), ...entries];
  const firstBundle = fromSize / TILE_WIDTH_BIGINT;
  return Array.from({ length: Math.ceil(combined.length / TILE_WIDTH) }, (_, i) => {
    const group = combined.slice(i * TILE_WIDTH, (i + 1) * TILE_WIDTH);
    const first = (firstBundle + BigInt(i)) * TILE_WIDTH_BIGINT;
    return {
      index: firstBundle + BigInt(i),
      width: group.length,
      data: concatBytes(...group.map((entry, offset) => layout.encodeEntry(entry, first + BigInt(offset)))),
    };
  });
};

export const bundlesBetween = (from: bigint, to: bigint): readonly bigint[] =>
  from >= to
    ? []
    : Array.from({ length: Number((to - 1n) / TILE_WIDTH_BIGINT - from / TILE_WIDTH_BIGINT + 1n) }, (_, i) => from / TILE_WIDTH_BIGINT + BigInt(i));
