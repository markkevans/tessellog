import {
  type Checkpoint,
  failure,
  inclusionProofFromTiles,
  type Result,
  success,
  verifyInclusion,
} from "@tessellog/core";
import { messageOf } from "@tessellog/core/internal";
import type { LogFetcher } from "./fetcher.js";
import type { ClientLayout } from "./layouts.js";
import { resultOf } from "./result-of.js";
import { requireTile } from "./tiles.js";

export type InclusionClaim = {
  readonly entry: Uint8Array;
  readonly index: bigint;
  readonly checkpoint: Checkpoint;
};

const hashOf = (layout: ClientLayout, entry: Uint8Array, index: bigint): Result<Uint8Array> => {
  try {
    return success(layout.leafHash(entry, index));
  } catch (error) {
    return failure(`can't hash the entry: ${messageOf(error)}`);
  }
};

export const proofFromFetcher = async (fetcher: LogFetcher, index: bigint, size: bigint): Promise<Result<readonly Uint8Array[]>> =>
  index >= size
    ? failure(`index ${index} is outside a checkpoint of size ${size}`)
    : resultOf(inclusionProofFromTiles({ leafIndex: index, treeSize: size, readTile: requireTile(fetcher) }));

type MismatchDescriber = (index: bigint, error: string) => string;

export const proveInclusionWith =
  (fetcher: LogFetcher, layout: ClientLayout, describeMismatch: MismatchDescriber = (_, error) => error) =>
  async ({ entry, index, checkpoint: { size, rootHash } }: InclusionClaim): Promise<Result<void>> => {
    const leafHash = hashOf(layout, entry, index);
    if (!leafHash.ok) {
      return leafHash;
    }
    const proof = await proofFromFetcher(fetcher, index, size);
    if (!proof.ok) {
      return proof;
    }
    const included = verifyInclusion({ leafIndex: index, treeSize: size, leafHash: leafHash.value, proof: proof.value, rootHash });
    return included.ok ? included : failure(describeMismatch(index, included.error));
  };
