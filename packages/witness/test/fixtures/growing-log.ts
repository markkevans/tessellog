import { encodeBundle, entriesPath, integrate, leafHash, tilePath, type BundleAddress, type TileAddress } from "@tessellog/core";
import { entry } from "./mirror.js";
import { signedCheckpoint } from "./log.js";

export type LogFiles = {
  readonly readTile: (address: TileAddress) => Promise<Uint8Array | undefined>;
  readonly readEntryBundle: (address: BundleAddress) => Promise<Uint8Array | undefined>;
};

export type GrowingLog = {
  readonly files: LogFiles;
  readonly growTo: (size: number) => Promise<{ readonly checkpoint: Uint8Array; readonly size: bigint }>;
};

const TILE = 256;

const bundlesUpTo = (size: number): readonly (readonly [string, Uint8Array])[] =>
  Array.from({ length: Math.ceil(size / TILE) }, (_, index) => {
    const width = Math.min(TILE, size - index * TILE);
    const entries = Array.from({ length: width }, (_, i) => entry(index * TILE + i));
    return [entriesPath({ index: BigInt(index), width }), encodeBundle(entries)] as const;
  });

export const growingLog = (): GrowingLog => {
  const tiles = new Map<string, Uint8Array>();
  const bundles = new Map<string, Uint8Array>();
  let grownSize = 0;
  return {
    files: {
      readTile: async (address) => tiles.get(tilePath(address)),
      readEntryBundle: async (address) => bundles.get(entriesPath(address)),
    },
    growTo: async (size) => {
      const integration = await integrate({
        fromSize: BigInt(grownSize),
        leafHashes: Array.from({ length: size - grownSize }, (_, i) => leafHash(entry(grownSize + i))),
        readTile: async (address) => {
          const tile = tiles.get(tilePath(address));
          if (tile === undefined) {
            throw new Error(`the growing log has no ${tilePath(address)}`);
          }
          return tile;
        },
      });
      integration.tiles.forEach((tile) => tiles.set(tilePath(tile), tile.hashes));
      bundlesUpTo(size).forEach(([path, bundle]) => bundles.set(path, bundle));
      grownSize = size;
      return { checkpoint: new TextEncoder().encode(await signedCheckpoint({ size })), size: BigInt(size) };
    },
  };
};
