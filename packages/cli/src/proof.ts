import { writeFile } from "node:fs/promises";
import { HASH_BYTES, leafHash, verifyTlogProof } from "@tessellog/core";
import { parse, position, usageError, type Command, type Context } from "./context.js";
import { EXIT_CODES } from "./exit-codes.js";
import { readBytes, readOptionalPolicy, readVerifier } from "./files.js";
import { clientFor, fetcherFor, LOG_OPTIONS } from "./logs.js";

const OPTIONS = {
  ...LOG_OPTIONS,
  index: { type: "string" },
  "extra-file": { type: "string" },
  out: { type: "string" },
  entry: { type: "string" },
  "leaf-hash": { type: "string" },
} as const;

type Values = ReturnType<typeof parse<typeof OPTIONS>>["values"];

const HEX_HASH = /^[0-9a-f]{64}$/;

const cannotVerify = (reason: string, context: Context): number => {
  context.err(`cannot verify: ${reason}`);
  return EXIT_CODES.cannotRun;
};

const leafHashFrom = async (values: Values, context: Context): Promise<Uint8Array | string> => {
  const hex = values["leaf-hash"];
  if (values.entry !== undefined && hex !== undefined) {
    return "give either an entry or a leaf hash, not both";
  }
  if (values.entry !== undefined) {
    return leafHash(await readBytes(values.entry, context));
  }
  if (hex === undefined) {
    return "give either an entry or a leaf hash";
  }
  return HEX_HASH.test(hex)
    ? Uint8Array.from({ length: HASH_BYTES }, (_, i) => parseInt(hex.slice(2 * i, 2 * i + 2), 16))
    : "a leaf hash must be 64 hex digits";
};

const make = async (values: Values, context: Context): Promise<number> => {
  const fetcher = fetcherFor(values, context);
  const logKey = values["log-key"];
  if (fetcher === undefined || logKey === undefined || values.index === undefined) {
    return usageError(proof, context);
  }
  const index = position("--index", values.index);
  const client = await clientFor({ fetcher, logKey, origin: values.origin, policy: values.policy }, context);
  const extraFile = values["extra-file"];
  const extra = extraFile === undefined ? undefined : await readBytes(extraFile, context);
  const made = await client.tlogProof({ index, ...(extra === undefined ? {} : { extra }) });
  if (!made.ok) {
    context.err(`cannot make a proof: ${made.error}`);
    return EXIT_CODES.failed;
  }
  if (values.out === undefined) {
    context.write(made.value);
  } else {
    await writeFile(context.path(values.out), made.value);
  }
  return EXIT_CODES.ok;
};

const check = async (values: Values, proofFile: string | undefined, context: Context): Promise<number> => {
  const logKey = values["log-key"];
  if (proofFile === undefined || logKey === undefined) {
    return usageError(proof, context);
  }
  const logVerifier = await readVerifier(logKey, context);
  const witnessPolicy = await readOptionalPolicy(values.policy, context);
  const hash = await leafHashFrom(values, context);
  if (typeof hash === "string") {
    return cannotVerify(hash, context);
  }
  const origin = values.origin ?? logVerifier.name;
  const verdict = await verifyTlogProof({
    proof: await readBytes(proofFile, context),
    leafHash: hash,
    origin,
    logVerifier,
    ...(witnessPolicy === undefined ? {} : { witnessPolicy }),
  });
  switch (verdict.kind) {
    case "verified":
      context.out(`verified: entry ${verdict.index} is in ${origin} at size ${verdict.checkpoint.size}`);
      return EXIT_CODES.ok;
    case "incomplete":
      context.err(`incomplete: ${verdict.error}`);
      return EXIT_CODES.incomplete;
    case "failed":
      context.err(`failed: ${verdict.error}`);
      return EXIT_CODES.failed;
  }
};

export const proof: Command = {
  name: "proof",
  summary: "make or check an offline proof (experimental)",
  usage: `usage: tessellog proof make (--url URL | --dir DIR) --log-key KEY --index N [--policy FILE]
                            [--origin NAME] [--extra-file FILE] [--out FILE]
       tessellog proof verify PROOF --log-key KEY (--entry FILE | --leaf-hash HEX)
                            [--policy FILE] [--origin NAME]

An offline proof (a tlog proof) is one file showing that an entry is in a
log, which anyone can check with no network. Experimental: the format is a
draft standard, so it may change in a minor release.

make writes a proof for the entry at position N, to --out or to standard
output. verify exits 0 if the proof holds, 1 if something is proven wrong,
2 if the witness policy isn't met, and 3 if it could not run.

  --log-key KEY    the log's verifier key, or a file holding it
  --policy FILE    require the witnesses in this policy`,
  run: async (args, context) => {
    const { values, positionals } = parse(args, OPTIONS);
    const [action, proofFile] = positionals;
    if (action === "make") {
      return make(values, context);
    }
    if (action === "verify") {
      return check(values, proofFile, context);
    }
    return usageError(proof, context);
  },
};
