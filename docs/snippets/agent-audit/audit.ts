import { readFile } from "node:fs/promises";
import { auditEvidence } from "@tessellog/audit-trail/experimental";
import { parsePolicy, verifierFromKey } from "@tessellog/core";

const policy = parsePolicy(await readFile("witnesses.policy", "utf8"));
if (!policy.ok) throw new Error(policy.error);

const report = await auditEvidence({
  evidence: await readFile("refund-1042.evidence.json", "utf8"),
  logVerifier: verifierFromKey(await readFile("log.pub", "utf8")),
  actorVerifiers: [verifierFromKey(await readFile("agent.pub", "utf8"))],
  witnessPolicy: policy.value,
  requireClosed: true,
});

console.log(report.message);
report.problems.slice(1).forEach((problem) => console.log(`  also: ${problem}`));
process.exitCode = { verified: 0, failed: 1, incomplete: 2 }[report.verdict];
