import type { Checkpoint, Result } from "@tessellog/core";
import type { LogClient, StreamedEntry } from "../../src/index.js";

export const latestCheckpointOf = async (client: LogClient): Promise<Checkpoint> => {
  const opened = await client.latestCheckpoint();
  if (!opened.ok) {
    throw new Error(opened.error);
  }
  return opened.value.checkpoint;
};

export const collect = async (stream: AsyncIterable<Result<StreamedEntry>>): Promise<readonly Result<StreamedEntry>[]> => {
  let collected: readonly Result<StreamedEntry>[] = [];
  for await (const item of stream) {
    collected = [...collected, item];
  }
  return collected;
};
