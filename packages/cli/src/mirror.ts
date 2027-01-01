import { openPosixMirrorStore } from "@tessellog/driver-posix/experimental";
import { serveNode } from "@tessellog/http/node";
import { createMirror } from "@tessellog/witness/experimental";
import { parse, releasing, reportErrors, untilStopped, usageError, wholeNumber, type Command } from "./context.js";
import { EXIT_CODES } from "./exit-codes.js";
import { readCosigner, readVerifier } from "./files.js";

export const mirror: Command = {
  name: "mirror",
  summary: "run a tlog-mirror over HTTP (experimental)",
  usage: `usage: tessellog mirror --storage-dir DIR --cosigner-key FILE --log KEY [--log KEY]...
                        [--port 2026] [--host 127.0.0.1]

Runs a tlog-mirror until stopped with Ctrl-C. It keeps a copy of each log
given by --log (a log's verifier key or a file holding one) in DIR, and
cosigns a checkpoint only once it holds every entry the checkpoint commits
to. It serves each copy under /<SHA-256 of the origin, hex>/, so a client
can read the log from the mirror. Logs push to it with
"tessellog serve --mirror", giving the "as a witness" key that keygen printed.`,
  run: async (args, context) => {
    const { values } = parse(args, {
      "storage-dir": { type: "string" },
      "cosigner-key": { type: "string" },
      log: { type: "string", multiple: true, default: [] },
      port: { type: "string", default: "2026" },
      host: { type: "string", default: "127.0.0.1" },
    });
    const storageDir = values["storage-dir"];
    const cosignerKey = values["cosigner-key"];
    if (storageDir === undefined || cosignerKey === undefined || values.log.length === 0) {
      return usageError(mirror, context);
    }
    const cosigner = await readCosigner(cosignerKey, context);
    const verifiers = await Promise.all(values.log.map((key) => readVerifier(key, context)));
    const logs = verifiers.map((verifier) => ({ origin: verifier.name, verifiers: [verifier] }));
    const port = wholeNumber("--port", values.port);
    const store = await openPosixMirrorStore({ root: context.path(storageDir) });
    const onError = reportErrors(context);
    await releasing(store.close, async () => {
      const server = await serveNode({
        handler: createMirror({ cosigners: [cosigner], logs, store, onError }).handle,
        port,
        host: values.host,
        onError,
      });
      context.out(`${cosigner.name} is mirroring ${logs.map(({ origin }) => origin).join(", ")} at ${server.url}`);
      await untilStopped(context.signal);
      await server.close();
    });
    return EXIT_CODES.ok;
  },
};
