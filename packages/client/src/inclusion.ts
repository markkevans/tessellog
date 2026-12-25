import {
  inclusionProofFromTiles,
  messageOf,
  verifyInclusion,
  type Checkpoint,
  type Result,
} from "@tessellog/core";
import type { LogFetcher } from "./fetcher.js";
import type { ClientLayout } from "./layouts.js";
import { failureFrom, requireTile } from "./tiles.js";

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

export const proveInclusionWith =
  (fetcher: LogFetcher, layout: ClientLayout) =>
  async ({ entry, index, checkpoint: { size, rootHash } }: InclusionClaim): Promise<Result<void>> => {
    if (index >= size) {
      return { ok: false, error: `index ${index} is outside a checkpoint of size ${size}` };
    }
    const leafHash = hashOf(layout, entry, index);
    if (!leafHash.ok) {
      return leafHash;
    }
    return inclusionProofFromTiles({
      leafIndex: index,
      treeSize: size,
      readTile: requireTile(fetcher),
    }).then(
      (proof) =>
        verifyInclusion({
          leafIndex: index,
          treeSize: size,
          leafHash: leafHash.value,
          proof,
          rootHash,
        }),
      failureFrom,
    );
  };
