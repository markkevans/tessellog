import type { Hashes } from "./merkle.js";
import { subtreeConsistencyProof } from "./subtrees.js";

export const inclusionProof = ({
  leafHashes,
  leafIndex,
}: {
  readonly leafHashes: Hashes;
  readonly leafIndex: bigint;
}): Hashes => {
  if (leafIndex < 0n || leafIndex >= BigInt(leafHashes.length)) {
    throw new RangeError(`leaf index ${leafIndex} is outside a tree of ${leafHashes.length}`);
  }
  return subtreeConsistencyProof({ leafHashes, start: leafIndex, end: leafIndex + 1n });
};

export const consistencyProof = ({
  leafHashes,
  oldSize,
}: {
  readonly leafHashes: Hashes;
  readonly oldSize: bigint;
}): Hashes => {
  if (oldSize < 1n || oldSize > BigInt(leafHashes.length)) {
    throw new RangeError(
      `old size ${oldSize} must be between 1 and the current size ${leafHashes.length}`,
    );
  }
  return subtreeConsistencyProof({ leafHashes, start: 0n, end: oldSize });
};
