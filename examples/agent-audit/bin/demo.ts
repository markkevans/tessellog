import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { claudeIsConfigured, REFUND_CONVERSATION, runDemo, scriptedClaude, SUPPORT_MODEL_ID } from "../src/index.js";

process.on("uncaughtException", (error) => {
  console.error(`cannot run: ${error.message}`);
  process.exit(3);
});

process.chdir(process.env["INIT_CWD"] ?? process.cwd());

const live = claudeIsConfigured(process.env);
console.log(
  live
    ? `live: the support agent runs on ${SUPPORT_MODEL_ID} through the Claude API (this run is billed)`
    : "offline: no ANTHROPIC_API_KEY is set, so a scripted Claude conversation plays instead",
);
const root = await mkdtemp(join(tmpdir(), "agent-audit-demo-"));
console.log(`working in ${root}`);
const result = await runDemo({
  root,
  claude: live ? new Anthropic() : scriptedClaude(REFUND_CONVERSATION).client,
  print: (line) => console.log(line),
});
console.log("");
for (const { scenario, verdict } of result.audits) {
  console.log(`${verdict.padEnd(10)} ${scenario}`);
}
