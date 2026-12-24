import { setTimeout as sleep } from "node:timers/promises";
import type { Context } from "./context.js";
import { EXIT_CODES } from "./exit-codes.js";

export type Polling = {
  readonly once: boolean;
  readonly interval: number;
};

export const keepPolling = async (
  poll: () => Promise<number | undefined>,
  context: Context,
  polling: Polling,
): Promise<number> => {
  const stopped = await poll();
  if (stopped !== undefined) {
    return stopped;
  }
  if (polling.once) {
    return EXIT_CODES.ok;
  }
  await sleep(polling.interval, undefined, { signal: context.signal }).catch(() => undefined);
  return context.signal.aborted ? EXIT_CODES.ok : keepPolling(poll, context, polling);
};
