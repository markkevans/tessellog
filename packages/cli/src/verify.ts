import { parse, position, usageError, type Command } from "./context.js";
import { EXIT_CODES } from "./exit-codes.js";
import { readBytes } from "./files.js";
import { clientFor, fetcherFor, LOG_OPTIONS, trustStoreFor } from "./logs.js";

export const verify: Command = {
  name: "verify",
  summary: "check that a file is in a log",
  usage: `usage: tessellog verify (--url URL | --dir DIR) --log-key KEY --index N [--policy FILE]
                        [--state FILE] [--origin NAME] FILE

Checks that FILE is the entry at position N of the log at URL, or in the
folder DIR: that the latest checkpoint is signed by the log's key (and its
witnesses, with --policy), and that a proof links FILE to it. Exits 0 if
so, and 1 if not.

  --log-key KEY    the log's verifier key, or a file holding it
  --policy FILE    also require the witnesses in this policy
  --state FILE     remember the checkpoint it trusted, and refuse a log that
                   later rewrites that history
  --origin NAME    the log's name, if it differs from the key's name`,
  run: async (args, context) => {
    const { values, positionals } = parse(args, { ...LOG_OPTIONS, index: { type: "string" } });
    const fetcher = fetcherFor(values, context);
    const logKey = values["log-key"];
    const [file] = positionals;
    if (fetcher === undefined || logKey === undefined || values.index === undefined || file === undefined) {
      return usageError(verify, context);
    }
    const index = position("--index", values.index);
    const client = await clientFor(
      { fetcher, logKey, origin: values.origin, policy: values.policy, trustStore: trustStoreFor(values.state, context) },
      context,
    );
    const verified = await client.verifyEntry({ entry: await readBytes(file, context), index });
    if (!verified.ok) {
      context.err(`failed: ${verified.error}`);
      return EXIT_CODES.failed;
    }
    context.out(`verified: ${file} is entry ${index} of ${verified.value.origin} (checkpoint size ${verified.value.size})`);
    return EXIT_CODES.ok;
  },
};
