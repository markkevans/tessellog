import { createMemoryMirrorStore } from "@tessellog/witness/experimental";
import { describeMirrorStore } from "../src/experimental.js";

describeMirrorStore("the memory mirror store", async () => ({
  store: createMemoryMirrorStore(),
  cleanup: async () => undefined,
}));
