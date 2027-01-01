import { openCheckpoint, type Checkpoint, type NoteSigner, type Result } from "@tessellog/core";
import { createAppender, createMemoryDriver } from "../../src/index.js";
import type { LogDriver } from "../../src/driver-contract.js";
import { LOG_KEY_NAME, logSigner, logVerifier } from "./keys.js";

export const entry = (text: string): Uint8Array => new TextEncoder().encode(text);

export const publishedLog = async (
  texts: readonly string[],
  signer: NoteSigner = logSigner(),
): Promise<{ readonly driver: LogDriver; readonly checkpoint: Uint8Array }> => {
  const driver = createMemoryDriver();
  const appender = createAppender({ driver, signer, batching: { writeAtSize: 1 }, checkpointInterval: 10 });
  await Promise.all(texts.map((text) => appender.add(entry(text))));
  const checkpoint = await appender.awaitPublication(BigInt(texts.length - 1));
  await appender.shutdown();
  return { driver, checkpoint };
};

export const checkpointIn = async (message: Uint8Array | undefined, origin: string = LOG_KEY_NAME): Promise<Checkpoint> => {
  if (message === undefined) {
    throw new Error("no checkpoint is published");
  }
  const opened = await openCheckpoint({ message, origin, logVerifier: logVerifier() });
  if (!opened.ok) {
    throw new Error(opened.error);
  }
  return opened.value.checkpoint;
};

export const countingCheckpointWrites = (): { driver: LogDriver; writes: () => number } => {
  const memory = createMemoryDriver();
  let count = 0;
  return {
    driver: {
      ...memory,
      writeCheckpoint: async (checkpoint, replaces) => {
        count += 1;
        await memory.writeCheckpoint(checkpoint, replaces);
      },
    },
    writes: () => count,
  };
};

export const required = <T>(result: Result<T>): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};
