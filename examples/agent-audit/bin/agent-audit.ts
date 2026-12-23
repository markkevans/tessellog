import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { EXIT_CODES, runAuditCommand } from "../src/index.js";

process.on("uncaughtException", (error) => {
  console.error(`cannot run: ${error.message}`);
  process.exit(3);
});

process.chdir(process.env["INIT_CWD"] ?? process.cwd());

const USAGE = `usage: agent-audit verify EVIDENCE --log-key VKEY --agent-key VKEY [--agent-key VKEY ...]
                          [--policy FILE] [--origin ORIGIN]

Checks an exported agent session offline: every record against its salted
commitment and the agent's signature, every commitment against a tlog proof
from the log, and that no event is missing.

Exits with 0 (verified), 1 (failed: something is proven wrong),
2 (incomplete: the witness policy is not met) or 3 (could not run).`;

const exitWith = (message: string): never => {
  console.error(message);
  return process.exit(EXIT_CODES.couldNotRun);
};

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    "log-key": { type: "string" },
    "agent-key": { type: "string", multiple: true },
    policy: { type: "string" },
    origin: { type: "string" },
  },
});

const [command, evidenceFile] = positionals;
if (command !== "verify" || evidenceFile === undefined) {
  exitWith(USAGE);
}

const outcome = await runAuditCommand({
  evidence: await readFile(evidenceFile ?? exitWith(USAGE), "utf8"),
  logKey: values["log-key"] ?? exitWith(USAGE),
  agentKeys: values["agent-key"] ?? [],
  policy: values.policy === undefined ? undefined : await readFile(values.policy, "utf8"),
  origin: values.origin,
});
(outcome.exitCode === EXIT_CODES.verified ? console.log : console.error)(outcome.lines.join("\n"));
process.exit(outcome.exitCode);
