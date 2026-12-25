import { concatBytes } from "@noble/hashes/utils.js";
import { TILE_WIDTH, TILE_WIDTH_BIGINT as WIDTH, toHex, type TileReader } from "@tessellog/core";
import type { BundleAddress, EntryBundle } from "./driver.js";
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
  const decoded = layout.decodeBundle(stored, address.index * WIDTH);
  if (!decoded.ok) {
    throw new Error(`corrupt entry bundle ${layout.entriesPath(address)}: ${decoded.error}`);
  }
  return decoded.value;
};

export const readBundleEntries = async (
  layout: EntryLayout,
  readBundle: BundleReader,
  address: BundleAddress,
): Promise<readonly Uint8Array[]> => decodeStoredBundle(layout, address, await readBundle(address));

const HASH_BYTES = 32;

const readPartialBundle = async (
  layout: EntryLayout,
  fromSize: bigint,
  readBundle: BundleReader,
  readTile: TileReader,
): Promise<readonly Uint8Array[]> => {
  const address = { index: fromSize / WIDTH, width: Number(fromSize % WIDTH) };
  if (address.width === 0) {
    return [];
  }
  const entries = await readBundleEntries(layout, readBundle, address);
  const tile = await readTile({ level: 0, ...address });
  const first = address.index * WIDTH;
  const matches = entries.every(
    (entry, i) => toHex(layout.leafHash(entry, first + BigInt(i))) === toHex(tile.slice(i * HASH_BYTES, (i + 1) * HASH_BYTES)),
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
  const firstBundle = fromSize / WIDTH;
  return Array.from({ length: Math.ceil(combined.length / TILE_WIDTH) }, (_, i) => {
    const group = combined.slice(i * TILE_WIDTH, (i + 1) * TILE_WIDTH);
    const first = (firstBundle + BigInt(i)) * WIDTH;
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
    : Array.from({ length: Number((to - 1n) / WIDTH - from / WIDTH + 1n) }, (_, i) => from / WIDTH + BigInt(i));
