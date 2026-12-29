import { createHash } from "node:crypto";
import { createMonitor } from "@tessellog/client";
import { parse, usageError, wholeNumber, type Command } from "./context.js";
import { clientFor, fetcherFor, LOG_OPTIONS, trustStoreFor } from "./logs.js";
import { keepPolling } from "./polling.js";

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
    return keepPolling(
      {
        poll: () => watched.poll(),
        onPolled: (polled) => {
          if (polled.stale) {
            context.err(
              `warning: the log served a checkpoint of size ${polled.served.size}, older than the size ${polled.checkpoint.size} already checked: it may be frozen or rolled back`,
            );
          }
          return undefined;
        },
      },
      context,
      { once: values.once, interval },
    );
  },
};
