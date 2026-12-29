import { equalBytes } from "./hex.js";
import { rootHash, type Hashes } from "./merkle.js";
import { verifyConsistency } from "./proofs.js";
import { failure, success, type Result } from "./result.js";
import type { TileReader } from "./tile-hashes.js";
import { consistencyProofFromTiles } from "./tile-proofs.js";

export type TreeHead = { readonly size: bigint; readonly rootHash: Uint8Array };

const EMPTY_ROOT = rootHash([]);

const hasForeignEmptyRoot = ({ size, rootHash: root }: TreeHead): boolean => size === 0n && !equalBytes(root, EMPTY_ROOT);

export const verifyGrowth = ({
  older,
  newer,
  proof,
}: {
  readonly older: TreeHead;
  readonly newer: TreeHead;
  readonly proof: Hashes;
}): Result<void> => {
  if (hasForeignEmptyRoot(older) || hasForeignEmptyRoot(newer)) {
    return failure("an empty checkpoint must have the empty root");
  }
  if (older.size === 0n) {
    return proof.length === 0 ? success(undefined) : failure("no proof is needed from an old size of zero");
  }
  return verifyConsistency({ oldSize: older.size, newSize: newer.size, oldRoot: older.rootHash, newRoot: newer.rootHash, proof });
};

export const verifyGrowthFromTiles = async ({
  older,
  newer,
  readTile,
}: {
  readonly older: TreeHead;
  readonly newer: TreeHead;
  readonly readTile: TileReader;
}): Promise<Result<void>> => {
  const needsProof = older.size > 0n && newer.size >= older.size;
  const proof = needsProof ? await consistencyProofFromTiles({ oldSize: older.size, newSize: newer.size, readTile }) : [];
  return verifyGrowth({ older, newer, proof });
};
