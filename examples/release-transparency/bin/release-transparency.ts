import { readFile, readdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import { formatCheckpoint, parseCheckpoint, parsePolicy, parseSignerKey, parseVerifierKey } from "@tessellog/core";
import { createReleaseWatcher, EXIT_CODES, publishFiles, runVerifyCommand } from "../src/index.js";

process.on("uncaughtException", (error) => {
  console.error(`cannot run: ${error.message}`);
  process.exit(3);
});

process.chdir(process.env["INIT_CWD"] ?? process.cwd());

const USAGE = `usage:
  release-transparency publish FILE... --project NAME --version VERSION --url LOG_URL
                       --log-key VKEY --signer-key FILE [--out DIR]
  release-transparency verify FILE --manifest FILE --proof FILE --publisher-key VKEY
                       --log-key VKEY [--policy FILE] [--origin ORIGIN]
  release-transparency watch --url LOG_URL --log-key VKEY --publisher-key VKEY --project NAME
                       --published DIR [--state FILE] [--interval-ms 60000] [--once]

publish  signs a manifest of the files, logs it, and writes NAME-VERSION.manifest
         and NAME-VERSION.tlog-proof beside them.
verify   checks a download before installing it. Exits with 0 (verified),
         1 (failed), 2 (incomplete: the witness policy is not met) or 3 (could not run).
watch    alerts on any release signed with your key that is not among the
         manifests in --published. Exits with 1 on an alert.`;

const exitWith = (message: string, code: number = EXIT_CODES.couldNotRun): never => {
  console.error(message);
  return process.exit(code);
};

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    project: { type: "string" },
    version: { type: "string" },
    url: { type: "string" },
    "log-key": { type: "string" },
    "signer-key": { type: "string" },
    "publisher-key": { type: "string" },
    out: { type: "string" },
    manifest: { type: "string" },
    proof: { type: "string" },
    policy: { type: "string" },
    origin: { type: "string" },
    published: { type: "string" },
    state: { type: "string" },
    "interval-ms": { type: "string", default: "60000" },
    once: { type: "boolean", default: false },
  },
});

const required = (value: string | undefined): string => value ?? exitWith(USAGE);
const [command, ...files] = positionals;

const logClient = (witnessPolicyText?: string) => {
  const logVerifier = parseVerifierKey(required(values["log-key"]));
  if (!logVerifier.ok) {
    return exitWith(`invalid log key: ${logVerifier.error}`);
  }
  const policy = witnessPolicyText === undefined ? undefined : parsePolicy(witnessPolicyText);
  if (policy !== undefined && !policy.ok) {
    return exitWith(`invalid policy: ${policy.error}`);
  }
  return createLogClient({
    fetcher: createHttpFetcher({ baseUrl: required(values.url) }),
    origin: values.origin ?? logVerifier.value.name,
    logVerifier: logVerifier.value,
    ...(policy === undefined ? {} : { witnessPolicy: policy.value }),
  });
};

const publish = async (): Promise<void> => {
  const signer = parseSignerKey((await readFile(required(values["signer-key"]), "utf8")).trim());
  if (!signer.ok || files.length === 0) {
    return exitWith(signer.ok ? USAGE : `invalid signer key: ${signer.error}`);
  }
  const written = await publishFiles({
    files,
    project: required(values.project),
    version: required(values.version),
    out: values.out ?? ".",
    publisher: signer.value,
    logUrl: required(values.url),
    client: logClient(),
    fetch: globalThis.fetch,
  });
  if (!written.ok) {
    return exitWith(`cannot publish: ${written.error}`, EXIT_CODES.failed);
  }
  console.log(`logged at index ${written.value.index}: ${written.value.manifest} and ${written.value.proof}`);
};

const verify = async (): Promise<never> => {
  const [file] = files;
  const outcome = await runVerifyCommand({
    artifactName: basename(required(file)),
    artifact: new Uint8Array(await readFile(required(file))),
    manifest: await readFile(required(values.manifest), "utf8"),
    proof: new Uint8Array(await readFile(required(values.proof))),
    publisherKey: required(values["publisher-key"]),
    logKey: required(values["log-key"]),
    policy: values.policy === undefined ? undefined : await readFile(values.policy, "utf8"),
    origin: values.origin,
  });
  (outcome.exitCode === EXIT_CODES.verified ? console.log : console.error)(outcome.line);
  return process.exit(outcome.exitCode);
};

const watch = async (): Promise<never> => {
  const publisher = parseVerifierKey(required(values["publisher-key"]));
  if (!publisher.ok) {
    return exitWith(`invalid publisher key: ${publisher.error}`);
  }
  const directory = required(values.published);
  const manifests = await readdir(directory);
  const published = new Set(
    await Promise.all(manifests.filter((name) => name.endsWith(".manifest")).map((name) => readFile(join(directory, name), "utf8"))),
  );
  const saved = values.state === undefined ? undefined : await readFile(values.state, "utf8").catch(() => undefined);
  const trusted = saved === undefined ? undefined : parseCheckpoint(saved);
  const watcher = createReleaseWatcher({
    client: logClient(),
    publisher: publisher.value,
    project: required(values.project),
    wasPublished: (manifest) => published.has(manifest),
    ...(trusted?.ok ? { trusted: trusted.value } : {}),
  });
  const loop = async (): Promise<never> => {
    const polled = await watcher.poll();
    if (!polled.ok) {
      return exitWith(`ALARM: ${polled.error}`, EXIT_CODES.failed);
    }
    polled.value.alerts.forEach(({ message }) => console.error(`ALERT: ${message}`));
    if (values.state !== undefined) {
      await writeFile(values.state, formatCheckpoint(polled.value.checkpoint));
    }
    if (polled.value.alerts.length > 0) {
      return process.exit(EXIT_CODES.failed);
    }
    if (values.once) {
      return process.exit(EXIT_CODES.verified);
    }
    await sleep(Number(values["interval-ms"]));
    return loop();
  };
  return loop();
};

if (command === "publish") {
  await publish();
} else if (command === "verify") {
  await verify();
} else if (command === "watch") {
  await watch();
} else {
  exitWith(USAGE);
}
