import { sameContent, type ObjectStore } from "@tessellog/appender/internal";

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
