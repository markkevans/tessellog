import { readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import { createTlogProofMaker } from "@tessellog/client/experimental";
import { parse, usageError, wholeNumber, type Command, type Context } from "./context.js";
import { EXIT_CODES } from "./exit-codes.js";
import { readBytes, readOptionalPolicy, readSigner, readVerifier } from "./files.js";
import { clientFor, clientOptionsFor, fetcherFor, LOG_OPTIONS, trustStoreFor } from "./logs.js";
import { keepPolling } from "./polling.js";
import { describeArtifact } from "./release/manifest.js";
import { publishRelease } from "./release/publish.js";
import { verifyDownload } from "./release/verify-download.js";
import { createReleaseWatcher } from "./release/watch.js";
import { reportVerdict } from "./verdicts.js";

const OPTIONS = {
  ...LOG_OPTIONS,
  project: { type: "string" },
  version: { type: "string" },
  "signer-key": { type: "string" },
  "publisher-key": { type: "string" },
  out: { type: "string" },
  manifest: { type: "string" },
  proof: { type: "string" },
  published: { type: "string" },
  "interval-ms": { type: "string", default: "60000" },
  once: { type: "boolean", default: false },
} as const;

type Values = ReturnType<typeof parse<typeof OPTIONS>>["values"];

const publish = async (values: Values, files: readonly string[], context: Context): Promise<number> => {
  const { project, version, url } = values;
  const logKey = values["log-key"];
  const signerKey = values["signer-key"];
  if (
    files.length === 0 ||
    project === undefined ||
    version === undefined ||
    url === undefined ||
    logKey === undefined ||
    signerKey === undefined
  ) {
    return usageError(release, context);
  }
  const publisher = await readSigner(signerKey, context);
  const clientOptions = await clientOptionsFor(
    { fetcher: createHttpFetcher({ baseUrl: url }), logKey, origin: values.origin, policy: values.policy },
    context,
  );
  const artifacts = await Promise.all(
    files.map(async (file) => describeArtifact(basename(file), await readBytes(file, context))),
  );
  const released = await publishRelease({
    manifest: { project, version, artifacts },
    publisher,
    logUrl: url,
    client: createLogClient(clientOptions),
    proofs: createTlogProofMaker(clientOptions),
    logVerifier: await readVerifier(logKey, context),
    origin: values.origin,
    witnessPolicy: await readOptionalPolicy(values.policy, context),
  });
  if (released.kind === "incomplete") {
    context.err(`cannot publish yet: ${released.error}`);
    return EXIT_CODES.incomplete;
  }
  if (released.kind === "failed") {
    context.err(`cannot publish: ${released.error}`);
    return EXIT_CODES.failed;
  }
  const stem = join(values.out ?? "", `${basename(project)}-${version}`);
  const manifest = `${stem}.manifest`;
  const proof = `${stem}.tlog-proof`;
  await writeFile(context.path(manifest), released.release.manifest);
  await writeFile(context.path(proof), released.release.proof);
  context.out(`logged at index ${released.release.index}: ${manifest} and ${proof}`);
  return EXIT_CODES.ok;
};

const verify = async (values: Values, file: string | undefined, context: Context): Promise<number> => {
  const { manifest, proof, project } = values;
  const publisherKey = values["publisher-key"];
  const logKey = values["log-key"];
  if (file === undefined || manifest === undefined || proof === undefined || publisherKey === undefined || logKey === undefined || project === undefined) {
    return usageError(release, context);
  }
  const publisher = await readVerifier(publisherKey, context);
  const logVerifier = await readVerifier(logKey, context);
  const witnessPolicy = await readOptionalPolicy(values.policy, context);
  const check = await verifyDownload({
    artifact: { name: basename(file), bytes: await readBytes(file, context) },
    manifest: await readFile(context.path(manifest), "utf8"),
    proof: await readBytes(proof, context),
    publisher,
    logVerifier,
    project,
    ...(values.origin === undefined ? {} : { origin: values.origin }),
    ...(witnessPolicy === undefined ? {} : { witnessPolicy }),
  });
  return reportVerdict(context, check.verdict, [check.message]);
};

const publishedManifests = async (directory: string, context: Context): Promise<ReadonlySet<string>> => {
  const names = await readdir(context.path(directory));
  const manifests = names.filter((name) => name.endsWith(".manifest"));
  return new Set(await Promise.all(manifests.map((name) => readFile(context.path(join(directory, name)), "utf8"))));
};

const watch = async (values: Values, context: Context): Promise<number> => {
  const fetcher = fetcherFor(values, context);
  const { published } = values;
  const logKey = values["log-key"];
  const publisherKey = values["publisher-key"];
  if (fetcher === undefined || logKey === undefined || publisherKey === undefined || published === undefined) {
    return usageError(release, context);
  }
  const interval = wholeNumber("--interval-ms", values["interval-ms"]);
  const publisher = await readVerifier(publisherKey, context);
  const client = await clientFor({ fetcher, logKey, origin: values.origin, policy: values.policy }, context);
  const trustStore = trustStoreFor(values.state, context);
  const known = await publishedManifests(published, context);
  const watcher = createReleaseWatcher({
    client,
    publisher,
    wasPublished: (manifest) => known.has(manifest),
    ...(trustStore === undefined ? {} : { trustStore }),
  });
  return keepPolling(
    {
      poll: () => watcher.poll(),
      onPolled: ({ checkpoint, alerts }) => {
        if (alerts.length > 0) {
          alerts.forEach(({ message }) => context.err(`ALERT: ${message}`));
          return EXIT_CODES.failed;
        }
        context.out(`checked ${checkpoint.origin} up to size ${checkpoint.size}: no releases you didn't publish`);
        return undefined;
      },
    },
    context,
    { once: values.once, interval },
  );
};

export const release: Command = {
  name: "release",
  summary: "publish, verify and watch software releases in a log",
  usage: `usage: tessellog release publish FILE... --project NAME --version VERSION --url URL
                                --log-key KEY --signer-key FILE [--out DIR]
       tessellog release verify FILE --manifest FILE --proof FILE --publisher-key KEY
                                --log-key KEY --project NAME [--policy FILE] [--origin NAME]
       tessellog release watch (--url URL | --dir DIR) --log-key KEY --publisher-key KEY
                                --published DIR [--policy FILE]
                                [--state FILE] [--interval-ms 60000] [--once]

publish signs a manifest listing each file's SHA-256 hash, adds it to the
log at URL, and writes NAME-VERSION.manifest and NAME-VERSION.tlog-proof
into --out (or the current folder). Exits 1 if the log won't take it.

verify checks a download before it is installed, with no network: that it
is listed in a manifest for --project signed with the publisher's key, and
that the manifest is in the log. Exits 0 if so, 1 if something is proven wrong, 2 if
the witness policy isn't met, and 3 if it could not run.

watch reads every new entry in the log and prints "ALERT: ..." and exits 1
for any release signed with the publisher's key that isn't among the
manifests in --published. It prints "ALARM: ..." and exits 1 if the log
itself doesn't check out.

Releases rely on offline proofs, so they are experimental like them.

  --log-key KEY        the log's verifier key, or a file holding it
  --signer-key FILE    the private key that signs releases
  --publisher-key KEY  the verifier key releases are signed with, or a file
                       holding it
  --policy FILE        also require the witnesses in this policy
  --state FILE         remember where watch got to, and what it trusted
  --origin NAME        the log's name, if it differs from the key's name
  --once               check once and exit`,
  run: async (args, context) => {
    const { values, positionals } = parse(args, OPTIONS);
    const [action, ...files] = positionals;
    if (action === "publish") {
      return publish(values, files, context);
    }
    if (action === "verify") {
      return verify(values, files[0], context);
    }
    if (action === "watch") {
      return watch(values, context);
    }
    return usageError(release, context);
  },
};
