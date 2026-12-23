import { randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { formatCheckpoint, parseCheckpoint } from "@tessellog/core";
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
  load: async () => {
    const text = await readIfPresent(path);
    if (text === undefined) {
      return undefined;
    }
    const parsed = parseCheckpoint(text);
    if (!parsed.ok) {
      throw new Error(`${path} does not hold a checkpoint: ${parsed.error}`);
    }
    return parsed.value;
  },
  save: async (checkpoint) => {
    const temporary = `${path}.${randomUUID()}.tmp`;
    await writeFile(temporary, formatCheckpoint(checkpoint));
    await rename(temporary, path);
  },
});
