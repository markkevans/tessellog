import { setTimeout as sleep } from "node:timers/promises";
import type { Result } from "@tessellog/core";
import type { Context } from "./context.js";
import { EXIT_CODES } from "./exit-codes.js";

export type Polling = {
  readonly once: boolean;
  readonly interval: number;
};

export type Poller<T> = {
  readonly poll: () => Promise<Result<T>>;
  readonly onPolled: (value: T) => number | undefined;
};

const pollOnce = async <T>({ poll, onPolled }: Poller<T>, context: Context): Promise<number | undefined> => {
  const polled = await poll();
  if (!polled.ok) {
    context.err(`ALARM: ${polled.error}`);
    return EXIT_CODES.failed;
  }
  return onPolled(polled.value);
};

export const keepPolling = async <T>(poller: Poller<T>, context: Context, polling: Polling): Promise<number> => {
  const stopped = await pollOnce(poller, context);
  if (stopped !== undefined) {
    return stopped;
  }
  if (polling.once) {
    return EXIT_CODES.ok;
  }
  await sleep(polling.interval, undefined, { signal: context.signal }).catch(() => undefined);
  return context.signal.aborted ? EXIT_CODES.ok : keepPolling(poller, context, polling);
};
