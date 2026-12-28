import { createAppender } from "@tessellog/appender";
import { openPosixDriver } from "@tessellog/driver-posix";
import { parse, releasing, usageError, type Command } from "./context.js";
import { EXIT_CODES } from "./exit-codes.js";
import { readBytes, readOptionalPolicy, readSigner } from "./files.js";

export const append: Command = {
  name: "append",
  summary: "add files to a log kept in a folder",
  usage: `usage: tessellog append --storage-dir DIR --private-key FILE [--witness-policy FILE] FILE...

Adds each FILE to the log in DIR as one entry, in the order given, then
publishes a checkpoint and exits. Creates the log if DIR is empty. Prints
each file's position (its index) in the log.

  --witness-policy FILE   publish only once the policy's witnesses have
                          countersigned`,
  run: async (args, context) => {
    const { values, positionals } = parse(args, {
      "storage-dir": { type: "string" },
      "private-key": { type: "string" },
      "witness-policy": { type: "string" },
    });
    const storageDir = values["storage-dir"];
    const privateKey = values["private-key"];
    if (storageDir === undefined || privateKey === undefined || positionals.length === 0) {
      return usageError(append, context);
    }
    const signer = await readSigner(privateKey, context);
    const policy = await readOptionalPolicy(values["witness-policy"], context);
    const inputs = await Promise.all(
      positionals.map(async (file) => ({ file, content: await readBytes(file, context) })),
    );
    const driver = await openPosixDriver({ root: context.path(storageDir) });
    const added = await releasing(driver.close, async () => {
      const appender = createAppender({
        driver,
        signer,
        ...(policy === undefined ? {} : { witnessing: { policy } }),
      });
      return releasing(appender.shutdown, () =>
        Promise.all(inputs.map(async ({ file, content }) => ({ file, index: (await appender.add(content)).index }))),
      );
    });
    added.forEach(({ file, index }) => context.out(`${file}: ${index}`));
    return EXIT_CODES.ok;
  },
};
