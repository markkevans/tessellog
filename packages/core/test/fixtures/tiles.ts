import { integrate, leafHash, tilePath, type TileAddress } from "../../src/index.js";

export const leafHashesFor = (count: number): readonly Uint8Array[] =>
  Array.from({ length: count }, (_, i) => leafHash(new TextEncoder().encode(`leaf ${i}`)));

export const tileReaderFor = async (leafHashes: readonly Uint8Array[]) => {
  const { tiles } = await integrate({
    fromSize: 0n,
    leafHashes,
    readTile: async () => {
      throw new Error("an empty tree has no tiles");
    },
  });
  const store = new Map(tiles.map((tile) => [tilePath(tile), tile.hashes] as const));
  return async (address: TileAddress): Promise<Uint8Array> => {
    const hashes = store.get(tilePath(address));
    if (hashes === undefined) {
      throw new Error(`missing tile ${tilePath(address)}`);
    }
    return hashes;
  };
};
