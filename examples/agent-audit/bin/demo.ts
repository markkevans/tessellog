import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runDemo } from "../src/index.js";

const root = await mkdtemp(join(tmpdir(), "agent-audit-demo-"));
console.log(`working in ${root}`);
const result = await runDemo({ root, print: (line) => console.log(line) });
console.log("");
for (const { scenario, verdict } of result.audits) {
  console.log(`${verdict.padEnd(10)} ${scenario}`);
}
