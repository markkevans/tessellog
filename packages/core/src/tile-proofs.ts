import { largestPowerOfTwoBelow } from "./bits.js";
import { nodeHash, rootHash, type Hashes } from "./merkle.js";
import { subtreeConsistencyProofFromTiles } from "./subtrees.js";
import { subtreeHasher, type TileReader } from "./tile-hashes.js";

export const inclusionProofFromTiles = async ({
  leafIndex,
  treeSize,
  readTile,
}: {
  readonly leafIndex: bigint;
  readonly treeSize: bigint;
  readonly readTile: TileReader;
}): Promise<Hashes> => {
  if (leafIndex < 0n || leafIndex >= treeSize) {
    throw new RangeError(`leaf index ${leafIndex} is outside a tree of ${treeSize}`);
  }
  return subtreeConsistencyProofFromTiles({ start: leafIndex, end: leafIndex + 1n, treeSize, readTile });
};

export const consistencyProofFromTiles = async ({
  oldSize,
  newSize,
  readTile,
}: {
  readonly oldSize: bigint;
  readonly newSize: bigint;
  readonly readTile: TileReader;
}): Promise<Hashes> => {
  if (oldSize < 1n || oldSize > newSize) {
    throw new RangeError(`old size ${oldSize} must be between 1 and the new size ${newSize}`);
  }
  return subtreeConsistencyProofFromTiles({ start: 0n, end: oldSize, treeSize: newSize, readTile });
};

export const rootFromTilesAndLeaves = async ({
  treeSize,
  start,
  leafHashes,
  readTile,
}: {
  readonly treeSize: bigint;
  readonly start: bigint;
  readonly leafHashes: Hashes;
  readonly readTile: TileReader;
}): Promise<Uint8Array> => {
  const end = start + BigInt(leafHashes.length);
  if (leafHashes.length === 0 || end > treeSize) {
    throw new RangeError(`leaves [${start}, ${end}) are not a non-empty run within a tree of ${treeSize}`);
  }
  const fromTiles = subtreeHasher(treeSize, readTile);
  const hash = async (from: bigint, to: bigint): Promise<Uint8Array> => {
    if (to <= start || from >= end) {
      return fromTiles(from, to);
    }
    if (from >= start && to <= end) {
      return rootHash(leafHashes.slice(Number(from - start), Number(to - start)));
    }
    const middle = from + largestPowerOfTwoBelow(to - from);
    return nodeHash(await hash(from, middle), await hash(middle, to));
  };
  return hash(0n, treeSize);
};
