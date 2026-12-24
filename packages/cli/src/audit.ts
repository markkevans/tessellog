import { readFile } from "node:fs/promises";
import { auditEvidence } from "@tessellog/audit-trail";
import { parse, usageError, type Command } from "./context.js";
import { EXIT_CODES } from "./exit-codes.js";
import { readOptionalPolicy, readVerifier } from "./files.js";

const VERDICT_CODES = { verified: EXIT_CODES.ok, failed: EXIT_CODES.failed, incomplete: EXIT_CODES.incomplete } as const;

export const audit: Command = {
  name: "audit",
  summary: "check an audit trail's evidence file offline",
  usage: `usage: tessellog audit EVIDENCE --log-key KEY --actor-key KEY [--actor-key KEY]...
                       [--policy FILE] [--origin NAME] [--require-closed]

Checks an evidence file exported from an audit trail (@tessellog/audit-trail),
with no network: that every event matches its record, was signed by its
actor and is in the log, and that no event is missing or repeated. Exits 0
if so, 1 if something is proven wrong, 2 if the witness policy isn't met,
and 3 if it could not run. Prints every problem it finds.

  --log-key KEY     the log's verifier key, or a file holding it
  --actor-key KEY   the verifier key of an actor whose events it holds, or a
                    file holding it; repeat it for each actor
  --policy FILE     also require the witnesses in this policy
  --origin NAME     the log's name, if it differs from the key's name
  --require-closed  fail unless the session ends with its closing event, so
                    events can't have been left off the end`,
  run: async (args, context) => {
    const { values, positionals } = parse(args, {
      "log-key": { type: "string" },
      "actor-key": { type: "string", multiple: true, default: [] },
      policy: { type: "string" },
      origin: { type: "string" },
      "require-closed": { type: "boolean", default: false },
    });
    const [evidenceFile] = positionals;
    const logKey = values["log-key"];
    if (evidenceFile === undefined || logKey === undefined || values["actor-key"].length === 0) {
      return usageError(audit, context);
    }
    const logVerifier = await readVerifier(logKey, context);
    const actorVerifiers = await Promise.all(values["actor-key"].map((key) => readVerifier(key, context)));
    const witnessPolicy = await readOptionalPolicy(values.policy, context);
    const report = await auditEvidence({
      evidence: await readFile(context.path(evidenceFile), "utf8"),
      logVerifier,
      actorVerifiers,
      ...(values.origin === undefined ? {} : { origin: values.origin }),
      requireClosed: values["require-closed"],
      ...(witnessPolicy === undefined ? {} : { witnessPolicy }),
    });
    const print = report.verdict === "verified" ? context.out : context.err;
    print(report.message);
    report.problems.slice(1).forEach((problem) => print(`  also: ${problem}`));
    if (report.verdict === "verified" && witnessPolicy === undefined) {
      context.err(
        "warning: no witness policy was given (--policy), so nothing shows that the log showed everyone the same history. Whoever runs the log could have rebuilt it.",
      );
    }
    return VERDICT_CODES[report.verdict];
  },
};
