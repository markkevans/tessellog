import { openPosixWitnessStore } from "@tessellog/driver-posix";
import { serveNode } from "@tessellog/http/node";
import { createWitness } from "@tessellog/witness";
import { createSubtreeSigner } from "@tessellog/witness/experimental";
import { parse, releasing, reportErrors, untilStopped, usageError, wholeNumber, type Command } from "./context.js";
import { EXIT_CODES } from "./exit-codes.js";
import { readCosigner, readSubtreeCosigner, readVerifier } from "./files.js";

type Handler = (request: Request) => Promise<Response>;

const withSubtrees = (subtrees: Handler, witness: Handler): Handler => (request) =>
  new URL(request.url).pathname.endsWith("/sign-subtree") ? subtrees(request) : witness(request);

export const witness: Command = {
  name: "witness",
  summary: "run a witness over HTTP",
  usage: `usage: tessellog witness --storage-dir DIR --cosigner-key FILE --log KEY [--log KEY]...
                         [--port 2025] [--host 127.0.0.1]

Runs a witness until stopped with Ctrl-C. It countersigns checkpoints from
the logs given by --log, each a log's verifier key or a file holding one,
but only if each checkpoint shows the log only grew. DIR remembers the last
checkpoint it countersigned for each log: back it up, and never restore an
older copy. Logs list this witness in their policy by the "as a witness" key
that keygen printed.`,
  run: async (args, context) => {
    const { values } = parse(args, {
      "storage-dir": { type: "string" },
      "cosigner-key": { type: "string" },
      log: { type: "string", multiple: true, default: [] },
      port: { type: "string", default: "2025" },
      host: { type: "string", default: "127.0.0.1" },
    });
    const storageDir = values["storage-dir"];
    const cosignerKey = values["cosigner-key"];
    if (storageDir === undefined || cosignerKey === undefined || values.log.length === 0) {
      return usageError(witness, context);
    }
    const cosigner = await readCosigner(cosignerKey, context);
    const subtreeCosigner = await readSubtreeCosigner(cosignerKey, context);
    const verifiers = await Promise.all(values.log.map((key) => readVerifier(key, context)));
    const logs = verifiers.map((verifier) => ({ origin: verifier.name, verifiers: [verifier] }));
    const port = wholeNumber("--port", values.port);
    const store = await openPosixWitnessStore({ root: context.path(storageDir) });
    const onError = reportErrors(context);
    await releasing(store.close, async () => {
      const witnessing = createWitness({ cosigners: [cosigner], logs, store, onError }).handle;
      const server = await serveNode({
        handler:
          subtreeCosigner === undefined
            ? witnessing
            : withSubtrees(createSubtreeSigner({ cosigners: [subtreeCosigner], logs, onError }).handle, witnessing),
        port,
        host: values.host,
        onError,
      });
      context.out(`${cosigner.name} is witnessing ${logs.map(({ origin }) => origin).join(", ")} at ${server.url}`);
      await untilStopped(context.signal);
      await server.close();
    });
    return EXIT_CODES.ok;
  },
};
