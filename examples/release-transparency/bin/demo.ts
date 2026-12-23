import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runDemo } from "../src/index.js";

process.on("uncaughtException", (error) => {
  console.error(`cannot run: ${error.message}`);
  process.exit(3);
});

process.chdir(process.env["INIT_CWD"] ?? process.cwd());

const root = await mkdtemp(join(tmpdir(), "release-transparency-demo-"));
console.log(`working in ${root}`);
const result = await runDemo({ root, print: (line) => console.log(line) });
console.log("");
for (const { scenario, verdict } of result.installs) {
  console.log(`${verdict.padEnd(10)} ${scenario}`);
}
