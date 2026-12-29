import { sameContent, type Coordinator, type ObjectStore, type TreeState } from "@tessellog/appender";
import { rootHash } from "@tessellog/core";

export const createMemoryObjectStore = (): ObjectStore => {
  const objects = new Map<string, Uint8Array>();
  return {
    get: async (key) => objects.get(key),
    put: async (key, data) => {
      objects.set(key, data);
    },
    create: async (key, data) => {
      if (objects.has(key)) {
        return false;
      }
      objects.set(key, data);
      return true;
    },
    replace: async (key, data, expected) => {
      if (!sameContent(objects.get(key), expected)) {
        return false;
      }
      objects.set(key, data);
      return true;
    },
    delete: async (key) => {
      objects.delete(key);
    },
    deleteMany: async (keys) => {
      keys.forEach((key) => objects.delete(key));
    },
    list: async (prefix) => [...objects.keys()].filter((key) => key.startsWith(prefix)).sort(),
  };
};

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
      const firstIndex = fromIndex > retainedFrom ? fromIndex : retainedFrom;
      const entries = sequenced.slice(Number(firstIndex - retainedFrom));
      return entries.length === 0 ? [] : [{ firstIndex, entries }];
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
      sequenced = sequenced.slice(Number(size - retainedFrom));
      retainedFrom = size;
    },
  };
};
