import { parse, usageError, type Command } from "./context.js";
import { EXIT_CODES } from "./exit-codes.js";
import { clientFor, fetcherFor, LOG_OPTIONS, trustStoreFor } from "./logs.js";

export const fsck: Command = {
  name: "fsck",
  summary: "check every entry and tile of a log",
  usage: `usage: tessellog fsck (--url URL | --dir DIR) --log-key KEY [--policy FILE]
                      [--state FILE] [--origin NAME]

Checks the whole log at URL, or in the folder DIR: that the latest
checkpoint is signed by the log's key (and its witnesses, with --policy),
that every entry bundle rebuilds the hash tiles the log serves, and that
the entries give the checkpoint's root. It reads every entry, so it takes
as long as downloading the log. Exits 0 if all is well, and 1 if not,
naming the first tile or bundle that is wrong.

  --log-key KEY    the log's verifier key, or a file holding it
  --policy FILE    also require the witnesses in this policy
  --state FILE     remember the checkpoint it trusted, and refuse a log that
                   later rewrites that history
  --origin NAME    the log's name, if it differs from the key's name`,
  run: async (args, context) => {
    const { values } = parse(args, LOG_OPTIONS);
    const fetcher = fetcherFor(values, context);
    const logKey = values["log-key"];
    if (fetcher === undefined || logKey === undefined) {
      return usageError(fsck, context);
    }
    const client = await clientFor(
      { fetcher, logKey, origin: values.origin, policy: values.policy, trustStore: trustStoreFor(values.state, context) },
      context,
    );
    const checked = await client.checkLog();
    if (!checked.ok) {
      context.err(`failed: ${checked.error}`);
      return EXIT_CODES.failed;
    }
    context.out(`checked: all ${checked.value.size} entries of ${checked.value.origin} and every tile match the checkpoint`);
    return EXIT_CODES.ok;
  },
};
