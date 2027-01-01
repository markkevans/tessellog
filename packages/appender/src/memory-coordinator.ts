import { rootHash } from "@tessellog/core";
import type { TreeState } from "./log-driver.js";
import type { Coordinator } from "./object-store-contracts.js";

export const createMemoryCoordinator = (): Coordinator => {
  let sequenced: readonly Uint8Array[] = [];
  let retainedFrom = 0n;
  let treeState: TreeState = { size: 0n, rootHash: rootHash([]) };
  return {
    sequence: async (entries) => {
      const firstIndex = retainedFrom + BigInt(sequenced.length);
      sequenced = [...sequenced, ...entries];
      return firstIndex;
    },
    readSequenced: async (fromIndex) => {
      if (fromIndex < retainedFrom) {
        throw new RangeError(`cannot read sequenced entries from ${fromIndex}: entries before ${retainedFrom} have been collected`);
      }
      const entries = sequenced.slice(Number(fromIndex - retainedFrom));
      return entries.length === 0 ? [] : [{ firstIndex: fromIndex, entries }];
    },
    readTreeState: async () => treeState,
    advanceTreeState: async (expectedSize, next) => {
      if (treeState.size !== expectedSize) {
        return false;
      }
      treeState = next;
      return true;
    },
    forgetSequencedBefore: async (size) => {
      if (size <= retainedFrom) {
        return;
      }
      sequenced = sequenced.slice(Number(size - retainedFrom));
      retainedFrom = size;
    },
  };
};
