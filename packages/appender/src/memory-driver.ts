import {
  entriesPath as tlogEntriesPath,
  partialPathsOf,
  rootHash,
  tilePath,
  tilesFilledBetween,
  type BundleAddress,
} from "@tessellog/core";
import type { LogDriver, TreeState } from "./log-driver.js";
import { CheckpointChangedError, TreeStateChangedError } from "./errors.js";
import { createMemoryCoordinator } from "./memory-coordinator.js";
import { sameContent } from "./same-content.js";

export const createMemoryDriver = ({
  entriesPath = tlogEntriesPath,
}: { readonly entriesPath?: (address: BundleAddress) => string } = {}): LogDriver => {
  const sequencer = createMemoryCoordinator();
  let treeState: TreeState = { size: 0n, rootHash: rootHash([]) };
  let objects: ReadonlyMap<string, Uint8Array> = new Map();
  let checkpoint: Uint8Array | undefined;
  let collected = 0n;
  return {
    sequence: (entries) => sequencer.sequence(entries),
    readSequenced: (fromIndex) => sequencer.readSequenced(fromIndex),
    readTreeState: async () => treeState,
    readTile: async (address) => objects.get(tilePath(address)),
    readEntryBundle: async (address) => objects.get(entriesPath(address)),
    writeIntegration: async ({ fromSize, size, rootHash: root, tiles, bundles }) => {
      if (treeState.size !== fromSize) {
        throw new TreeStateChangedError();
      }
      objects = new Map([
        ...objects,
        ...tiles.map((tile) => [tilePath(tile), tile.hashes] as const),
        ...bundles.map((bundle) => [entriesPath(bundle), bundle.data] as const),
      ]);
      treeState = { size, rootHash: root };
    },
    readCheckpoint: async () => checkpoint,
    writeCheckpoint: async (signed, replaces) => {
      if (!sameContent(checkpoint, replaces)) {
        throw new CheckpointChangedError();
      }
      checkpoint = signed;
    },
    collectGarbage: async (upToSize) => {
      const obsolete = new Set(partialPathsOf(tilesFilledBetween({ fromSize: collected, toSize: upToSize }), entriesPath));
      objects = new Map([...objects].filter(([path]) => !obsolete.has(path)));
      await sequencer.forgetSequencedBefore(upToSize);
      collected = upToSize;
    },
  };
};
