# Tutorial: an audit trail for an AI agent

When an AI agent acts for you, by refunding a customer, changing a record or sending a message, someone may later need to know exactly what it did. Logs on your own servers don't settle that: whoever runs the servers could have edited them.

This tutorial gives an agent an audit trail that an auditor can check **without trusting you**. When you finish:
- every step the agent takes is recorded, and signed with the agent's own key;
- the records stay private, in your own store. The public log holds only a fingerprint of each one;
- an auditor can check, offline, that no step was changed, added or left out, and that independent witnesses saw the log;
- you can delete a session's records later, for example under a data-protection request, and the log still makes sense.

It takes about twenty minutes, and runs without an AI model or an API key: a short script plays the part of the agent. The [`agent-audit`](../../examples/agent-audit) example does the same with a real agent, built with AWS Strands on Claude. If transparency logs are new to you, read [Understanding transparency logs](./transparency-logs.md) first.

## How it works

For each step the agent takes, the audit trail:
1. writes the step down as an **event**: who did it (the *actor*, here the agent), which session it belongs to, its number in the session, the time, its kind, and the details;
2. turns it into a **commitment**: a [hash](./merkle-trees-and-proofs.md#hashes) of the event mixed with a random *salt*, which reveals nothing about it ([Logging sensitive data](./sensitive-data.md));
3. has the agent **sign** the commitment with its own key, so nobody can invent steps in the agent's name;
4. adds the commitment to the **log**, and keeps the event, salt and signature in your **evidence store**.

The numbers let an auditor see that no step is missing. The commitments in the log mean that no step can be changed or removed later without the auditor noticing.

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

Three key pairs: one for the log, one for the agent, and one for a witness.

```sh
npx tessellog keygen --name audit.example.com/agents --out log
npx tessellog keygen --name support-agent --out agent
npx tessellog keygen --name witness.example.com --out witness --mldsa
```

The agent's key is the important new one. It belongs to the agent, not to whoever runs the log, so the log's operator can't sign steps as if the agent had taken them. In a real deployment, keep `agent.key` wherever the agent runs, and `log.key` wherever the log runs.

## 2. A witness

A witness countersigns the log's checkpoints, so the log can't show the auditor one history and everyone else another ([Witnesses and split views](./witnesses-and-split-views.md)). Start one in a second terminal, in the same folder, and leave it running:

```sh
npx tessellog witness --storage-dir witness-state --cosigner-key witness.key --log log.pub
```

Then write a witness [policy](./glossary.md), which says which witnesses must countersign (here, the one witness `W` is the whole quorum):

```sh
printf 'witness W %s http://127.0.0.1:2025/\nquorum W\n' "$(cat witness.pub)" > witnesses.policy
```

For an ML-DSA witness, its public key is also the key a policy lists. For other keys, copy the `as a witness:` line that `keygen` printed. In a real deployment, the witness belongs to someone else ([Finding witnesses](./witnessing.md#finding-witnesses)).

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
  store: createFileEvidenceStore({ root: "evidence" }),
  signer: signerFromKey(await readFile("agent.key", "utf8")),
});

const session = await recorder.startSession("refund-1042");
await session.record("prompt", { text: "Order 1042 arrived broken. Can I have a refund?" });
await session.record("tool_call", { tool: "lookup_order", input: { orderId: "1042" } });
await session.record("tool_result", { tool: "lookup_order", output: { status: "delivered", amount: 49.99 } });
await session.record("human_approval", { approver: "support lead", approved: true });
const last = await session.record("decision", { action: "refund", orderId: "1042", amount: 49.99 });

await appender.awaitPublication(last.index);
await appender.shutdown();
await driver.close();
console.log(`recorded ${last.sequence + 1} events in session refund-1042`);
```

The witness from step 2 must still be running: the script waits for the witness to countersign, and waits for ever if it can't reach it. Run it with `npx tsx record.ts` (`npx tsx` runs a TypeScript file directly, without a build step). It prints `recorded 5 events in session refund-1042`.

Two folders now exist:
- **`evidence/refund-1042`** holds the five events, with their salts and the agent's signatures. This is private. Keep it as safe as the data it describes.
- **`agent-log`** is the public log. Each entry is a 32-byte commitment and nothing else: the order number, the amount and the customer's words appear nowhere in it.

In a real agent, `session.record` is called from the agent framework's hooks, as each step happens: when the model replies, before and after each tool call, and when a person approves something. The event kinds are up to you. The [`agent-audit`](../../examples/agent-audit) example shows the hooks for AWS Strands, including one that makes a person approve every refund before it happens.

## 4. Export the evidence

When an auditor asks about a session, you export it. Save this as `export.ts` and run `npx tsx export.ts`:

<!-- snippet: agent-audit/export.ts -->
```ts
import { readFile, writeFile } from "node:fs/promises";
import { exportSession } from "@tessellog/audit-trail";
import { createFileEvidenceStore } from "@tessellog/audit-trail/node";
import { createLogClient } from "@tessellog/client";
import { createFileFetcher } from "@tessellog/client/node";
import { verifierFromKey } from "@tessellog/core";

const client = createLogClient({
  fetcher: createFileFetcher({ root: "agent-log" }),
  logVerifier: verifierFromKey(await readFile("log.pub", "utf8")),
});
const evidence = await exportSession({
  store: createFileEvidenceStore({ root: "evidence" }),
  client,
  session: "refund-1042",
});
if (!evidence.ok) throw new Error(evidence.error);

await writeFile("refund-1042.evidence.json", evidence.value);
console.log("wrote refund-1042.evidence.json");
```

`refund-1042.evidence.json` holds each event with its salt and signature, plus an offline proof that its commitment is in the log, countersigned by the witness. It is everything the auditor needs.

> **Experimental.** The offline proofs follow a draft standard ([tlog-proof](https://c2sp.org/tlog-proof)), so the evidence format may change in a minor release. See [ADR 13](../adr/0013-offline-proofs-with-tlog-proof.md).

## 5. Audit it

The auditor needs only the evidence file and three public things: the log's key, the agent's key and the witness policy. They need no access to your systems, and no network. Save this as `audit.ts` and run `npx tsx audit.ts`:

<!-- snippet: agent-audit/audit.ts -->
```ts
import { readFile } from "node:fs/promises";
import { auditEvidence } from "@tessellog/audit-trail";
import { parsePolicy, verifierFromKey } from "@tessellog/core";

const policy = parsePolicy(await readFile("witnesses.policy", "utf8"));
if (!policy.ok) throw new Error(policy.error);

const report = await auditEvidence({
  evidence: await readFile("refund-1042.evidence.json", "utf8"),
  logVerifier: verifierFromKey(await readFile("log.pub", "utf8")),
  actorVerifiers: [verifierFromKey(await readFile("agent.pub", "utf8"))],
  witnessPolicy: policy.value,
});

console.log(report.message);
report.problems.slice(1).forEach((problem) => console.log(`  also: ${problem}`));
process.exitCode = { verified: 0, failed: 1, incomplete: 2 }[report.verdict];
```

```text
verified: 5 events of session refund-1042 by support-agent are in audit.example.com/agents and match their records
```

That one line means:
- every event matches the record it claims to be;
- the agent signed every event;
- every event's commitment is in the log, in a checkpoint the witness countersigned;
- the session has every event from the first to the last, with none missing or repeated.

One thing the numbering can't show is events left off the **end**: evidence holding events 0 to 2 of a five-event session looks complete. So end each session with a closing event, such as `session.record("session_closed", { events: 6 })`, and have auditors expect it. Evidence without its closing event is incomplete.

The script exits with 0 when all of that holds, 1 when something is proven wrong, and 2 when the evidence is genuine but the witness policy isn't met.

An auditor who doesn't write code can make the same check with the `tessellog` command:

```sh
npx tessellog audit refund-1042.evidence.json --log-key log.pub --actor-key agent.pub --policy witnesses.policy
```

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

The changed record no longer matches the commitment the agent signed and the log holds. Now put the original back, and instead leave out the person's approval, event 3:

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
```

Every remaining event still checks out, but the numbering shows that one was taken away. Put the original back with `cp original.json refund-1042.evidence.json`.

## 7. Forget a session

Records about people can't be kept forever. To forget a session, delete its records wherever they are: in the evidence store (here, the `evidence/refund-1042` folder, or `store.forget("refund-1042")` in code), and in any evidence file you exported.

```sh
rm -r evidence/refund-1042 refund-1042.evidence.json original.json
```

The log keeps its five commitments. Without the records and salts, they reveal nothing, and nobody can work out what they were. They still show that five events happened in the log's history, so the log stays consistent and every other session can still be audited.

## Going further

- **A real agent.** The [`agent-audit`](../../examples/agent-audit) example records a Strands agent on Claude as it works, including human approval of refunds. `pnpm --filter @tessellog/example-agent-audit demo` runs it from this repository, offline, or against Claude if `ANTHROPIC_API_KEY` is set.
- **Publish the log.** Auditors only need your evidence files, but publishing the log's public files (everything in `agent-log` except `.state/`) lets anyone [monitor](./verifying.md#monitoring) that it only grows. Serve them from any web host or cloud storage ([Choosing a storage driver](./drivers.md)).
- **More witnesses.** Ask several independent witnesses, and require, say, two of three ([Witnessing](./witnessing.md)).
- **One key per agent.** Give each agent its own key, and pass every agent's verifier key to `actorVerifiers`. The audit report names the agents that signed.
- **People, not just agents.** The actor can be anyone with a key, such as a member of staff approving an action. The same audit trail works for any record of who did what.
