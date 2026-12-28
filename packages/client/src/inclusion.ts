import {
  inclusionProofFromTiles,
  messageOf,
  verifyInclusion,
  type Checkpoint,
  type Result,
} from "@tessellog/core";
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
    return { ok: true, value: layout.leafHash(entry, index) };
  } catch (error) {
    return { ok: false, error: `can't hash the entry: ${messageOf(error)}` };
  }
};

export const proofFromFetcher = async (fetcher: LogFetcher, index: bigint, size: bigint): Promise<Result<readonly Uint8Array[]>> =>
  index >= size
    ? { ok: false, error: `index ${index} is outside a checkpoint of size ${size}` }
    : resultOf(inclusionProofFromTiles({ leafIndex: index, treeSize: size, readTile: requireTile(fetcher) }));

export const proveInclusionWith =
  (fetcher: LogFetcher, layout: ClientLayout) =>
  async ({ entry, index, checkpoint: { size, rootHash } }: InclusionClaim): Promise<Result<void>> => {
    const leafHash = hashOf(layout, entry, index);
    if (!leafHash.ok) {
      return leafHash;
    }
    const proof = await proofFromFetcher(fetcher, index, size);
    return proof.ok ? verifyInclusion({ leafIndex: index, treeSize: size, leafHash: leafHash.value, proof: proof.value, rootHash }) : proof;
  };
