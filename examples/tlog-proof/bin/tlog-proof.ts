import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createHttpFetcher, createLogClient, type LogFetcher } from "@tessellog/client";
import { createFileFetcher } from "@tessellog/client/node";
import { parsePolicy, parseVerifierKey } from "@tessellog/core";
import { EXIT_CODES, verifyProof } from "../src/index.js";

process.on("uncaughtException", (error) => {
  console.error(`cannot run: ${error.message}`);
  process.exit(3);
});

process.chdir(process.env["INIT_CWD"] ?? process.cwd());

const USAGE = `usage: tlog-proof make   (--url URL | --dir DIR) --verifier-key VKEY --index N
                        [--origin ORIGIN] [--policy FILE] [--extra-file FILE] [--out FILE]
       tlog-proof verify PROOF --verifier-key VKEY (--entry FILE | --leaf-hash HEX)
                        [--origin ORIGIN] [--policy FILE]

Experimental: c2sp.org/tlog-proof is still a draft, so the format may change.

verify exits with 0 (verified), 1 (failed: something is proven wrong),
2 (incomplete: the witness policy is not met) or 3 (could not run).`;

const exitWith = (message: string): never => {
  console.error(message);
  return process.exit(EXIT_CODES.couldNotRun);
};

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: "string" },
    dir: { type: "string" },
    "verifier-key": { type: "string" },
    origin: { type: "string" },
    policy: { type: "string" },
    index: { type: "string" },
    "extra-file": { type: "string" },
    out: { type: "string" },
    entry: { type: "string" },
    "leaf-hash": { type: "string" },
  },
});

const readOptional = async (file: string | undefined): Promise<Uint8Array | undefined> =>
  file === undefined ? undefined : new Uint8Array(await readFile(file));

const readText = async (file: string | undefined): Promise<string | undefined> =>
  file === undefined ? undefined : readFile(file, "utf8");

const [command, proofFile] = positionals;
const verifierKey = values["verifier-key"] ?? exitWith(USAGE);

const make = async (): Promise<void> => {
  const verifier = parseVerifierKey(verifierKey);
  if (!verifier.ok) {
    return exitWith(`invalid verifier key: ${verifier.error}`);
  }
  const policyText = await readText(values.policy);
  const policy = policyText === undefined ? undefined : parsePolicy(policyText);
  if (policy !== undefined && !policy.ok) {
    return exitWith(`invalid policy: ${policy.error}`);
  }
  const fetcher: LogFetcher =
    values.url !== undefined
      ? createHttpFetcher({ baseUrl: values.url })
      : createFileFetcher({ root: values.dir ?? exitWith(USAGE) });
  const index = /^(?:0|[1-9][0-9]*)$/.test(values.index ?? "") ? BigInt(values.index ?? "") : exitWith(USAGE);
  const client = createLogClient({
    fetcher,
    origin: values.origin ?? verifier.value.name,
    logVerifier: verifier.value,
    ...(policy === undefined ? {} : { witnessPolicy: policy.value }),
  });
  const extra = await readOptional(values["extra-file"]);
  const proof = await client.tlogProof({ index, ...(extra === undefined ? {} : { extra }) });
  if (!proof.ok) {
    console.error(`cannot make a proof: ${proof.error}`);
    return process.exit(EXIT_CODES.failed);
  }
  if (values.out === undefined) {
    process.stdout.write(proof.value);
    return;
  }
  await writeFile(values.out, proof.value);
};

const verify = async (): Promise<never> => {
  const proof = await readFile(proofFile ?? exitWith(USAGE));
  const outcome = await verifyProof({
    proof: new Uint8Array(proof),
    verifierKey,
    origin: values.origin,
    policy: await readText(values.policy),
    entry: await readOptional(values.entry),
    leafHashHex: values["leaf-hash"],
  });
  (outcome.exitCode === EXIT_CODES.verified ? console.log : console.error)(outcome.message);
  return process.exit(outcome.exitCode);
};

if (command === "make") {
  await make();
} else if (command === "verify") {
  await verify();
} else {
  exitWith(USAGE);
}
