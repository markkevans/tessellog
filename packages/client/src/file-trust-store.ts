import { randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { isNotFound } from "./not-found.js";
import type { CheckpointStore } from "./trust.js";

const readIfPresent = (path: string): Promise<string | undefined> =>
  readFile(path, "utf8").catch((error: unknown) => {
    if (isNotFound(error)) {
      return undefined;
    }
    throw error;
  });

export const createFileCheckpointStore = ({ path }: { readonly path: string }): CheckpointStore => ({
  load: () => readIfPresent(path),
  save: async (signedCheckpoint) => {
    const temporary = `${path}.${randomUUID()}.tmp`;
    await writeFile(temporary, signedCheckpoint);
    await rename(temporary, path);
  },
});
