# agent-audit

A tamper-evident audit trail for an AI agent. It records each step of an agent's session (prompts, model responses, tool calls and results, decisions and human approvals) so that, later, an auditor can check offline that:
- every step happened as recorded, and none was changed;
- the agent itself vouched for each step;
- no step is missing from the session;
- the log published every step, and independent witnesses saw the log.

Nothing private goes into the log. Prompts, outputs and customer data stay in your evidence store. The public log holds only 32-byte salted commitments ([Logging sensitive data](../../docs/guides/sensitive-data.md)).

```sh
pnpm --filter @tessellog/example-agent-audit demo
```

The demo runs a scripted customer-support agent through a refund, against a real log served over HTTP and a witness that cosigns it. It exports the session, audits it, and shows the auditor catching an edited record, a dropped event, and a checkpoint missing a witness the policy requires. Finally it forgets the session: the evidence is deleted, and the log keeps only its commitments. It leaves the files an auditor needs in a temporary directory and prints the command to verify them:

```sh
pnpm --filter @tessellog/example-agent-audit agent-audit verify refund-1042.evidence.json \
  --log-key "$(cat log.pub)" --agent-key "$(cat support-agent.pub)" --policy witnesses.policy
```

`verify` exits with 0 (verified), 1 (failed: something is proven wrong), 2 (incomplete: the witness policy is not met) or 3 (could not run). It prints every problem it finds.

## How a step is recorded

For each step, the recorder:
1. builds an event: agent, session, sequence number, time, kind and JSON content, checked by a Zod schema;
2. encodes it as canonical JSON ([RFC 8785](https://www.rfc-editor.org/rfc/rfc8785)), so the same event always gives the same bytes;
3. commits to it: `SHA-256(domain ‖ salt ‖ record)`, with a fresh 16-byte salt;
4. has the agent sign the commitment with its own key, as a signed note, so the operator can't invent steps in the agent's name;
5. adds the commitment to the log, and keeps the record, salt and signature in the evidence store.

The sequence numbers let an auditor see that a session is complete. Exporting a session adds a [tlog proof](https://c2sp.org/tlog-proof) for each step, so the evidence file can be checked with nothing but the log's key, the agent's key and a witness policy.

## Using it in your own agent

Create a recorder with `createAuditRecorder({ appender, store, agentSigner })`, start a session with `startSession(id)`, and call the session's `record(kind, content)` from your agent loop wherever something worth auditing happens. [`src/support-agent.ts`](./src/support-agent.ts) shows the calls in place. It is a scripted agent that stands in for a model, so the example needs no model provider or API key.

## Files

- [`src/recorder.ts`](./src/recorder.ts), [`src/seal.ts`](./src/seal.ts) and [`src/store.ts`](./src/store.ts): recording, sealing and keeping events.
- [`src/evidence.ts`](./src/evidence.ts) and [`src/audit.ts`](./src/audit.ts): exporting a session and auditing it offline.
- [`src/canonical-json.ts`](./src/canonical-json.ts): RFC 8785, checked against the reference implementation's test data.
- [`src/demo.ts`](./src/demo.ts): the end-to-end demo, which the tests also run.

The tlog-proof format is still a draft, so the evidence format may change with it. See [ADR 13](../../docs/adr/0013-offline-proofs-with-tlog-proof.md).
