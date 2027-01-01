import { createAppender } from "@tessellog/appender";
import { openPosixDriver } from "@tessellog/driver-posix";
import { createLogHandler } from "@tessellog/http";
import { serveNode } from "@tessellog/http/node";
import { startMirroring } from "@tessellog/witness/experimental";
import { parse, releasing, reportErrors, untilStopped, usageError, wholeNumber, type Command } from "./context.js";
import { EXIT_CODES } from "./exit-codes.js";
import { readMirror, readOptionalPolicy, readSigner } from "./files.js";

export const serve: Command = {
  name: "serve",
  summary: "run a log over HTTP, kept in a folder",
  usage: `usage: tessellog serve --storage-dir DIR --private-key FILE [--port 2024] [--host 127.0.0.1]
                       [--checkpoint-interval-ms 1000] [--witness-policy FILE]
                       [--mirror "KEY URL"]...

Runs the log kept in DIR (creating it if DIR is empty) until stopped with
Ctrl-C. POST /add adds the request body as an entry. GET serves the
checkpoint, tiles and entry bundles. Anyone who can reach the port can add
entries, so keep the default host, or put an authenticating proxy in front.

  --witness-policy FILE   publish checkpoints only once the policy's witnesses
                          have countersigned
  --mirror "KEY URL"      push each published checkpoint and its entries to the
                          tlog-mirror at URL, whose key is KEY (experimental)`,
  run: async (args, context) => {
    const { values } = parse(args, {
      "storage-dir": { type: "string" },
      "private-key": { type: "string" },
      port: { type: "string", default: "2024" },
      host: { type: "string", default: "127.0.0.1" },
      "checkpoint-interval-ms": { type: "string", default: "1000" },
      "witness-policy": { type: "string" },
      mirror: { type: "string", multiple: true, default: [] },
    });
    const storageDir = values["storage-dir"];
    const privateKey = values["private-key"];
    if (storageDir === undefined || privateKey === undefined) {
      return usageError(serve, context);
    }
    const signer = await readSigner(privateKey, context);
    const policy = await readOptionalPolicy(values["witness-policy"], context);
    const mirrors = values.mirror.map(readMirror);
    const port = wholeNumber("--port", values.port);
    const checkpointInterval = wholeNumber("--checkpoint-interval-ms", values["checkpoint-interval-ms"]);
    const onError = reportErrors(context);
    const driver = await openPosixDriver({ root: context.path(storageDir) });
    await releasing(driver.close, async () => {
      const mirroring = startMirroring({ mirrors, files: driver, onError });
      await releasing(mirroring.stop, async () => {
        const appender = createAppender({
          driver,
          signer,
          checkpointInterval,
          onError,
          onPublished: mirroring.published,
          ...(policy === undefined ? {} : { witnessing: { policy } }),
        });
        await releasing(appender.shutdown, async () => {
          const server = await serveNode({ handler: createLogHandler({ appender, onError }), port, host: values.host, onError });
          context.out(`serving ${signer.name} at ${server.url}`);
          await untilStopped(context.signal);
          await server.close();
        });
      });
    });
    return EXIT_CODES.ok;
  },
};
