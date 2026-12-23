import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { createMonitor, type Monitor } from "@tessellog/client";
import { parse, usageError, wholeNumber, type Command, type Context } from "./context.js";
import { EXIT_CODES } from "./exit-codes.js";
import { clientFor, fetcherFor, LOG_OPTIONS, trustStoreFor } from "./logs.js";

const watch = async (watched: Monitor, context: Context, { once, interval }: { readonly once: boolean; readonly interval: number }): Promise<number> => {
  const polled = await watched.poll();
  if (!polled.ok) {
    context.err(`ALARM: ${polled.error}`);
    return EXIT_CODES.failed;
  }
  if (once) {
    return EXIT_CODES.ok;
  }
  await sleep(interval, undefined, { signal: context.signal }).catch(() => undefined);
  return context.signal.aborted ? EXIT_CODES.ok : watch(watched, context, { once, interval });
};

export const monitor: Command = {
  name: "monitor",
  summary: "watch a log, and raise the alarm if it misbehaves",
  usage: `usage: tessellog monitor (--url URL | --dir DIR) --log-key KEY [--policy FILE] [--state FILE]
                         [--origin NAME] [--interval-ms 5000] [--once]

Watches the log at URL, or in the folder DIR, until stopped with Ctrl-C.
It proves every entry, and prints "index<TAB>SHA-256 of the entry" for each.
If the log rewrites its history, or serves anything that doesn't check out,
it prints "ALARM: ..." and exits 1.

  --log-key KEY    the log's verifier key, or a file holding it
  --policy FILE    also require the witnesses in this policy
  --state FILE     remember where it got to, and what it trusted, across runs
  --origin NAME    the log's name, if it differs from the key's name
  --once           check once and exit`,
  run: async (args, context) => {
    const { values } = parse(args, {
      ...LOG_OPTIONS,
      "interval-ms": { type: "string", default: "5000" },
      once: { type: "boolean", default: false },
    });
    const fetcher = fetcherFor(values, context);
    const logKey = values["log-key"];
    if (fetcher === undefined || logKey === undefined) {
      return usageError(monitor, context);
    }
    const interval = wholeNumber("--interval-ms", values["interval-ms"]);
    const client = await clientFor({ fetcher, logKey, origin: values.origin, policy: values.policy }, context);
    const trustStore = trustStoreFor(values.state, context);
    const watched = createMonitor({
      client,
      ...(trustStore === undefined ? {} : { trustStore }),
      onEntry: async ({ index, entry }) => {
        context.out(`${index}\t${createHash("sha256").update(entry).digest("hex")}`);
      },
    });
    return watch(watched, context, { once: values.once, interval });
  },
};
