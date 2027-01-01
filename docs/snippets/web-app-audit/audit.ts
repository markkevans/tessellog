import { readFile } from "node:fs/promises";
import { auditEvidence } from "@tessellog/audit-trail/experimental";
import { verifierFromKey } from "@tessellog/core";

const file = process.argv[2] ?? "";
const report = await auditEvidence({
  evidence: await readFile(file, "utf8"),
  logVerifier: verifierFromKey(await readFile("log.pub", "utf8")),
  actorVerifiers: [verifierFromKey(await readFile("app.pub", "utf8"))],
});

console.log(report.message);
report.problems.slice(1).forEach((problem) => console.log(`  also: ${problem}`));
process.exitCode = { verified: 0, failed: 1, incomplete: 2 }[report.verdict];
