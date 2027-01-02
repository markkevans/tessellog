# Tutorial: an audit trail for an AI agent

When an AI agent acts for you, it might refund a customer, change a record or send a message. Later, someone may need to know exactly what it did. Logs on your own servers can't settle that, because whoever runs the servers could have edited them.

In this tutorial you'll give an agent an audit trail that an auditor can check **without trusting you**. By the end:
- every step the agent takes is recorded and signed with the agent's own key;
- the records stay private, in your own store, and the public log holds only a fingerprint of each one;
- an auditor can check offline that no step was changed, added or left out, and that independent witnesses saw the log;
- you can delete a session's records later, for example after a data-protection request, and the log still makes sense.

It takes about twenty minutes. You don't need an AI model or an API key, because a short script plays the part of the agent. The [`agent-audit`](../../examples/agent-audit) example does the same with a real agent, built with AWS Strands on Claude. If transparency logs are new to you, start with [Understanding transparency logs](./transparency-logs.md).

## How it works

For each step the agent takes, the audit trail does four things:
1. It writes the step down as an **event**. An event says who did it, which session it belongs to, its number in the session, the time, its kind and the details. Whoever did it is called the *actor*. Here, that's the agent.
2. It turns the event into a **commitment**. This is a [hash](./merkle-trees-and-proofs.md#hashes) of the event mixed with a random value called a *salt*. The commitment reveals nothing about the event ([Logging sensitive data](./sensitive-data.md)).
3. The agent **signs** the commitment with its own key, so nobody can invent steps in the agent's name.
4. It adds the commitment to the **log**, and keeps the event, salt and signature in your **evidence store**.

The numbers let an auditor see that no step is missing, and a closing event shows that none were left off the end. Because the commitments are in the log, nobody can change or remove a step later without the auditor noticing.

There are limits to what the audit shows. It checks the sessions it is given, so it can't show that you haven't held back a whole session. And if the same team runs the log, holds the agent's key and hands over the evidence, that team could rebuild the whole log. Independent witnesses prevent that, which is why this tutorial uses one, and an auditor who keeps a checkpoint from an earlier audit can check that the log has only grown since.

## Set up a project

You need Node.js 24 or later.

```sh
mkdir agent-audit-tutorial && cd agent-audit-tutorial
npm init -y
npm pkg set type=module
npm install @tessellog/core @tessellog/appender @tessellog/client @tessellog/driver-posix @tessellog/audit-trail
npm install --save-dev tsx @tessellog/cli
```

`@tessellog/audit-trail` does the recording and checking. `@tessellog/cli` is the [`tessellog` command](./cli.md), used here for keys and the witness.

## 1. Keys

You need three key pairs: one for the log, one for the agent and one for a witness.

```sh
npx tessellog keygen --name audit.example.com/agents --out log
npx tessellog keygen --name support-agent --out agent
npx tessellog keygen --name witness.example.com --out witness --mldsa
```

The agent's key is the one that matters most here. It belongs to the agent, not to whoever runs the log. That way the log's operator can't sign steps as if the agent had taken them. In a real deployment, keep `agent.key` wherever the agent runs and `log.key` wherever the log runs.

## 2. A witness

A witness countersigns the log's checkpoints. This stops the log showing the auditor one history and everyone else another ([Witnesses and split views](./witnesses-and-split-views.md)). Start one in a second terminal, in the same folder, and leave it running:

```sh
npx tessellog witness --storage-dir witness-state --cosigner-key witness.key --log log.pub
```

Then write a witness [policy](./glossary.md). It says which witnesses must countersign. Here the one witness, `W`, is the whole quorum:

```sh
printf 'witness W %s http://127.0.0.1:2025/\nquorum W\n' "$(cat witness.pub)" > witnesses.policy
```

For an ML-DSA witness, the public key is also the key a policy lists. For other kinds of key, copy the `as a witness:` line that `keygen` printed. In a real deployment, the witness belongs to someone else ([Finding witnesses](./witnessing.md#finding-witnesses)).

## 3. Record a session

Save this as `record.ts`. It opens the log in the `agent-log` folder and records one session: a customer asking for a refund, the agent looking up the order, a person approving the refund, and the agent's decision.

<!-- snippet: agent-audit/record.ts -->
```ts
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
```

The witness from step 2 must still be running. The script waits for the witness to countersign, and it will wait indefinitely if it can't reach the witness. Run it with `npx tsx record.ts`. The `npx tsx` command runs a TypeScript file directly, without a build step. The last line, `session.close()`, records a final event that counts the session's events, so an auditor can tell nothing was left off the end. The script prints `recorded 6 events in session refund-1042`.

Two folders now exist:
- `evidence/refund-1042` holds the six events, with their salts and the agent's signatures. It's private, so keep it as safe as the data it describes.
- `agent-log` is the public log. Each entry is a 32-byte commitment and nothing else. The order number, the amount and the customer's words appear nowhere in it.

In a real agent, you call `session.record` from the agent framework's hooks as each step happens: when the model replies, before and after each tool call, and when a person approves something. You choose the event kinds. For an AWS Strands agent, `recordAgent({ agent, session })` from `@tessellog/audit-trail/strands` adds the hooks for prompts, replies, tool calls and tool results. The [`agent-audit`](../../examples/agent-audit) example uses it, and adds one hook of its own that makes a person approve every refund before it happens.

## 4. Export the evidence

When an auditor asks about a session, you export it. Save this as `export.ts` and run `npx tsx export.ts`:

<!-- snippet: agent-audit/export.ts -->
```ts
import { readFile, writeFile } from "node:fs/promises";
import { exportSession } from "@tessellog/audit-trail/experimental";
import { createFileEvidenceStore } from "@tessellog/audit-trail/node";
import { createTlogProofMaker } from "@tessellog/client/experimental";
import { createFileFetcher } from "@tessellog/client/node";
import { verifierFromKey } from "@tessellog/core";

const proofs = createTlogProofMaker({
  fetcher: createFileFetcher({ root: "agent-log" }),
  logVerifier: verifierFromKey(await readFile("log.pub", "utf8")),
});
const evidence = await exportSession({
  store: await createFileEvidenceStore({ root: "evidence" }),
  proofs,
  session: "refund-1042",
});
if (!evidence.ok) throw new Error(evidence.error);

await writeFile("refund-1042.evidence.json", evidence.value);
console.log("wrote refund-1042.evidence.json");
```

`refund-1042.evidence.json` holds each event with its salt and signature. For each event it also holds an offline proof that its commitment is in the log, countersigned by the witness. That's everything the auditor needs.

> **Experimental.** The offline proofs follow a draft standard ([tlog-proof](https://c2sp.org/tlog-proof)), so the evidence format may change in a minor release. See [ADR 13](../adr/0013-offline-proofs-with-tlog-proof.md). [The audit-trail evidence format](./audit-evidence.md) describes the bundle, for checking it without tessellog.

## 5. Audit it

The auditor needs only the evidence file and three public things: the log's key, the agent's key and the witness policy. They don't need access to your systems or a network. Save this as `audit.ts` and run `npx tsx audit.ts`:

<!-- snippet: agent-audit/audit.ts -->
```ts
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
```

```text
verified: 6 events of session refund-1042 by support-agent are in audit.example.com/agents and match their records
```

That one line tells the auditor five things:
- every event matches the record it claims to be;
- the agent signed every event;
- every event's commitment is in the log, in a checkpoint the witness countersigned;
- the session has every event from the first to the last, with none missing or repeated;
- the session ends with its closing event, so none were left off the end.

The numbering alone can't show events left off the end, because evidence holding events 0 to 2 would look complete. That's what the closing event is for. The audit passes `requireClosed: true`, so evidence without its closing event fails.

The script exits with 0 when all of that holds, 1 when something is proven wrong, and 2 when the evidence is genuine but the witness policy isn't met.

An auditor who doesn't write code can run the same check with the `tessellog` command:

```sh
npx tessellog audit refund-1042.evidence.json --log-key log.pub --actor-key agent.pub --policy witnesses.policy --require-closed
```

An auditor without Node.js can check the same file on the [Verify a proof](../verify.md) page, which runs in the browser and uploads nothing.

## 6. Try to cheat

Events are numbered from 0, so the agent's decision is event 4 and the person's approval is event 3. Keep a copy of the evidence, then change the refund in the decision from 49.99 to 499.99:

```sh
cp refund-1042.evidence.json original.json
node -e '
const fs = require("node:fs");
const evidence = JSON.parse(fs.readFileSync("refund-1042.evidence.json", "utf8"));
evidence.events[4].record = evidence.events[4].record.replace("49.99", "499.99");
fs.writeFileSync("refund-1042.evidence.json", JSON.stringify(evidence, null, 2));
'
npx tsx audit.ts
```

```text
failed: event 4: support-agent did not attest this record
```

The changed record no longer matches the commitment that the agent signed and the log holds. Now put the original back. This time, leave out the person's approval, event 3:

```sh
cp original.json refund-1042.evidence.json
node -e '
const fs = require("node:fs");
const evidence = JSON.parse(fs.readFileSync("refund-1042.evidence.json", "utf8"));
evidence.events.splice(3, 1);
fs.writeFileSync("refund-1042.evidence.json", JSON.stringify(evidence, null, 2));
'
npx tsx audit.ts
```

```text
failed: session refund-1042 is missing event 3
  also: session refund-1042's closing event says it has 6 events, but it has 5
```

Every remaining event still checks out, but the numbering shows that one was taken away, and the closing event's count no longer matches. Put the original back with `cp original.json refund-1042.evidence.json`.

## 7. Forget a session

Records about people can't be kept forever. To forget a session, delete its records wherever they are. That means the evidence store and any evidence file you exported. Here the evidence store is the `evidence/refund-1042` folder. In code, you'd call `store.forget("refund-1042")`.

```sh
rm -r evidence/refund-1042 refund-1042.evidence.json original.json
```

The log keeps its six commitments. Without the records and salts they reveal nothing, and nobody can work out what they were. They still show that six events happened in the log's history. So the log stays consistent, and every other session can still be audited.

## Going further

- To see a real agent, look at the [`agent-audit`](../../examples/agent-audit) example. It records a Strands agent on Claude as it works, including human approval of refunds. `pnpm --filter @tessellog/example-agent-audit demo` runs it from this repository. It runs offline, or against Claude if `ANTHROPIC_API_KEY` is set.
- You can publish the log. Auditors only need your evidence files. But if you publish the log's public files, anyone can [monitor](./verifying.md#monitoring) that it only grows. The public files are everything in `agent-log` except `.state/`. Serve them from any web host or cloud storage ([Choosing a storage driver](./drivers.md)).
- You can ask several independent witnesses, and require, say, two of three ([Witnessing](./witnessing.md)).
- Give each agent its own key, and pass every agent's verifier key to `actorVerifiers`. The audit report names the agents that signed.
- The actor doesn't have to be an agent. It can be anyone with a key, such as a member of staff approving an action. The same audit trail works for any record of who did what.
