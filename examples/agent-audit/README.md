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

The demo runs a customer-support agent built with [AWS Strands Agents](https://strandsagents.com) on Claude through a refund, against a real log served over HTTP and a witness that cosigns it.
- **With an API key** (`ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN` set), it calls Claude Sonnet 5.5 (`claude-sonnet-5-5`) through the Claude API. Each run is a short, billed conversation.
- **Without one,** a scripted Claude conversation plays through the same Strands agent and Anthropic SDK, so the demo still runs offline. The tests and CI always use the script, and never call the API.

It exports the session, audits it, and shows the auditor catching an edited record, a dropped event, and a checkpoint missing a witness the policy requires. Finally it forgets the session: the evidence is deleted, and the log keeps only its commitments. It leaves the files an auditor needs in a temporary directory and prints the command to verify them:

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

## The agent: Strands on Claude

[`src/strands-agent.ts`](./src/strands-agent.ts) builds the agent with `@strands-agents/sdk` and its Anthropic provider:
- **Model:** Claude Sonnet 5.5 at `medium` effort, with server-side refusal fallbacks (`fallbacks: "default"`) so a declined request is retried on another model.
- **Tools:** `lookup_order` and `issue_refund`, with Zod schemas.
- **Recording:** two hooks record each step as it happens, and the agent waits for each step to be recorded before it continues:
  - `ModelMessageEvent` records Claude's text and tool calls as soon as the model returns them.
  - `MessageAddedEvent` records the customer's prompt and each tool result.
- **Approval gate:** `BeforeToolCallEvent` puts a person in front of every `issue_refund` call. Their decision is recorded as a `human_approval` event, and a refusal cancels the tool call. Approval can't be skipped, and it shows in the audit trail between Claude's request and the refund.
- **Thinking:** Claude's thinking blocks are not recorded. Claude Sonnet 5.5 returns them empty by default.

To audit your own agent, start a session with `createAuditRecorder({ appender, store, agentSigner }).startSession(id)` and call the session's `record(kind, content)` from the agent's hooks, as `createSupportAgent` does.

## Files

- [`src/recorder.ts`](./src/recorder.ts), [`src/seal.ts`](./src/seal.ts) and [`src/store.ts`](./src/store.ts): recording, sealing and keeping events.
- [`src/evidence.ts`](./src/evidence.ts) and [`src/audit.ts`](./src/audit.ts): exporting a session and auditing it offline.
- [`src/canonical-json.ts`](./src/canonical-json.ts): RFC 8785, checked against the reference implementation's test data.
- [`src/strands-agent.ts`](./src/strands-agent.ts) and [`src/scripted-claude.ts`](./src/scripted-claude.ts): the Strands agent, and the scripted Claude conversation that replays Messages API streams for tests and offline runs.
- [`src/demo.ts`](./src/demo.ts): the end-to-end demo, which the tests also run.

The tlog-proof format is still a draft, so the evidence format may change with it. See [ADR 13](../../docs/adr/0013-offline-proofs-with-tlog-proof.md).
