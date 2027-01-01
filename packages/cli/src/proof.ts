import { writeFile } from "node:fs/promises";
import { failure, fromHex, HASH_BYTES, leafHash, type Result, success } from "@tessellog/core";
import { verifyTlogProof } from "@tessellog/core/experimental";
import { parse, position, usageError, type Command, type Context } from "./context.js";
import { EXIT_CODES } from "./exit-codes.js";
import { readBytes, readOptionalPolicy, readVerifier } from "./files.js";
import { createTlogProofMaker } from "@tessellog/client/experimental";
import { clientOptionsFor, fetcherFor, LOG_OPTIONS } from "./logs.js";
import { reportVerdict } from "./verdicts.js";

const OPTIONS = {
  ...LOG_OPTIONS,
  index: { type: "string" },
  "extra-file": { type: "string" },
  out: { type: "string" },
  entry: { type: "string" },
  "leaf-hash": { type: "string" },
} as const;

type Values = ReturnType<typeof parse<typeof OPTIONS>>["values"];

const cannotVerify = (reason: string, context: Context): number => {
  context.err(`cannot verify: ${reason}`);
  return EXIT_CODES.cannotRun;
};

const leafHashFrom = async (values: Values, context: Context): Promise<Result<Uint8Array>> => {
  const hex = values["leaf-hash"];
  if (values.entry !== undefined && hex !== undefined) {
    return failure("give either an entry or a leaf hash, not both");
  }
  if (values.entry !== undefined) {
    return success(leafHash(await readBytes(values.entry, context)));
  }
  if (hex === undefined) {
    return failure("give either an entry or a leaf hash");
  }
  const decoded = fromHex(hex);
  return decoded.ok && decoded.value.length === HASH_BYTES ? decoded : failure("a leaf hash must be 64 hex digits");
};

const make = async (values: Values, context: Context): Promise<number> => {
  const fetcher = fetcherFor(values, context);
  const logKey = values["log-key"];
  if (fetcher === undefined || logKey === undefined || values.index === undefined) {
    return usageError(proof, context);
  }
  const index = position("--index", values.index);
  const proofs = createTlogProofMaker(await clientOptionsFor({ fetcher, logKey, origin: values.origin, policy: values.policy }, context));
  const extraFile = values["extra-file"];
  const extra = extraFile === undefined ? undefined : await readBytes(extraFile, context);
  const made = await proofs.make({ index, ...(extra === undefined ? {} : { extra }) });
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
  if (!hash.ok) {
    return cannotVerify(hash.error, context);
  }
  const origin = values.origin ?? logVerifier.name;
  const verdict = await verifyTlogProof({
    proof: await readBytes(proofFile, context),
    leafHash: hash.value,
    origin,
    logVerifier,
    ...(witnessPolicy === undefined ? {} : { witnessPolicy }),
  });
  const message =
    verdict.kind === "verified"
      ? `verified: entry ${verdict.index} is in ${origin} at size ${verdict.checkpoint.size}`
      : `${verdict.kind}: ${verdict.error}`;
  return reportVerdict(context, verdict.kind, [message]);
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
