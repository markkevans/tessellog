import { createMemoryMirrorStore } from "@tessellog/witness";
import { describeMirrorStore } from "../src/index.js";

describeMirrorStore("the memory mirror store", async () => ({
  store: createMemoryMirrorStore(),
  cleanup: async () => undefined,
}));
