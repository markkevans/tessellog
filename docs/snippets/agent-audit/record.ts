import { readFile } from "node:fs/promises";
import { createAppender } from "@tessellog/appender";
import { createAuditRecorder } from "@tessellog/audit-trail";
import { createFileEvidenceStore } from "@tessellog/audit-trail/node";
import { parsePolicy, signerFromKey } from "@tessellog/core";
import { openPosixDriver } from "@tessellog/driver-posix";

const policy = parsePolicy(await readFile("witnesses.policy", "utf8"));
if (!policy.ok) throw new Error(policy.error);

const driver = await openPosixDriver({ root: "agent-log" });
const appender = createAppender({
  driver,
  signer: signerFromKey(await readFile("log.key", "utf8")),
  witnessing: { policy: policy.value },
  checkpointInterval: 1000,
});
const recorder = createAuditRecorder({
  appender,
  store: await createFileEvidenceStore({ root: "evidence" }),
  signer: signerFromKey(await readFile("agent.key", "utf8")),
});

const session = await recorder.startSession("refund-1042");
await session.record("prompt", { text: "Order 1042 arrived broken. Can I have a refund?" });
await session.record("tool_call", { tool: "lookup_order", input: { orderId: "1042" } });
await session.record("tool_result", { tool: "lookup_order", output: { status: "delivered", amount: 49.99 } });
await session.record("human_approval", { approver: "support lead", approved: true });
await session.record("decision", { action: "refund", orderId: "1042", amount: 49.99 });
const last = await session.close();

await appender.awaitPublication(last.index);
await appender.shutdown();
await driver.close();
console.log(`recorded ${last.sequence + 1} events in session refund-1042`);
