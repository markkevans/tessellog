# @tessellog/audit-trail

[Documentation](https://markkevans.github.io/tessellog/guides/agent-audit) · [API reference](https://markkevans.github.io/tessellog/api/@tessellog/audit-trail/)

Part of [tessellog](https://markkevans.github.io/tessellog/), a TypeScript library for transparency logs. New to transparency logs? Start with the [Overview](https://markkevans.github.io/tessellog/guides/concepts).

This package keeps a **tamper-evident audit trail**: a record of what happened, such as each step an AI agent took or each change a person made, that an auditor can check later without trusting you. **Nothing private goes into the public log.** The records stay in your own store, and the log holds only a fingerprint of each one.

For each event, it:
1. writes the event as canonical JSON ([RFC 8785](https://www.rfc-editor.org/rfc/rfc8785)), so the same event always gives the same bytes;
2. makes a *salted commitment* to it, a hash that reveals nothing about the record ([Logging sensitive data](https://markkevans.github.io/tessellog/guides/sensitive-data));
3. has the actor (whoever took the step) sign the commitment with their own key, so nobody can invent events in their name;
4. adds the commitment to the log, and keeps the record, salt and signature in your store.

Later, `exportSession` writes an evidence file for one session, and `auditEvidence` checks it offline. The numbering catches events taken out of the middle, but not events left off the end. So end each session with `close()`, which records a closing event that counts the session's events, and have auditors pass `requireClosed: true`. Auditors can also run `npx tessellog audit` from [`@tessellog/cli`](https://www.npmjs.com/package/@tessellog/cli). It checks that every event matches its record, was signed by its actor and is in the log, that no event is missing or repeated, and, with a witness policy, that independent witnesses saw the log.

```sh
npm install @tessellog/audit-trail @tessellog/appender @tessellog/client @tessellog/core
```

You also need a storage driver for the log, such as `@tessellog/driver-posix` or `@tessellog/driver-aws`.

- `createAuditRecorder({ appender, store, signer })`, then `startSession(id)` and `record(kind, content)`. `content` is any JSON value, except that it can't hold a key named `__proto__` or contain itself. `resumeSession(id)` carries on a session after a restart. Each event is saved as pending before it's added to the log, so if the process stops part-way through, `resumeSession` finishes that event first. If the add itself rejects, `record` clears the pending event before rejecting, so an event you were told failed never appears in the trail, and a retry gets the same number. Once an event is saved, `record` resolves even if clearing its pending copy fails; the leftover copy is replaced by the next record, or cleared by `resumeSession`. An `EvidenceStore` therefore has `savePending`, `readPending` and `clearPending` as well as `save`, `read` and `forget`.
- From `@tessellog/audit-trail/experimental`: `exportSession({ store, proofs, session })`, where `proofs` is a `createTlogProofMaker` from `@tessellog/client/experimental`, and `auditEvidence({ evidence, logVerifier, actorVerifiers, witnessPolicy?, requireClosed? })`. `close()` on a session ends it.
- `createMemoryEvidenceStore()`, `createObjectEvidenceStore({ objects, prefix })` for S3 or R2 (it lists a session's objects, so it needs list permission), or `createFileEvidenceStore({ root })` from `@tessellog/audit-trail/node`. The last two return a promise, because they check the store's format marker (`.format`) as they open it. A store's `forget(session)` deletes a session's records, leaving only the log's commitments.
- `recordAgent({ agent, session })` from `@tessellog/audit-trail/strands` records an [AWS Strands](https://strandsagents.com) agent as it works: each prompt (`prompt`), model reply (`model_response`), tool call (`tool_call`) and tool result (`tool_result`), in order. Install `@strands-agents/sdk` 1.29 or later alongside; the main entry doesn't need it. Record anything else, such as a person approving a step, with `session.record` from your own hooks.

The main entry runs in browsers, so an auditor can check evidence in a web page. The evidence file carries offline proofs (tlog proofs), whose format is still a draft standard, so the evidence format is **experimental** and may change in a minor release. [The audit-trail evidence format](https://markkevans.github.io/tessellog/guides/audit-evidence) describes every byte, for checking evidence without tessellog.

Two tutorials walk through it: [an audit trail for an AI agent](https://markkevans.github.io/tessellog/guides/agent-audit) and [an audit log for a web app on AWS](https://markkevans.github.io/tessellog/guides/web-app-audit).

## Licence

Apache-2.0. Part of [tessellog](https://github.com/markkevans/tessellog), a TypeScript port of [Tessera](https://github.com/transparency-dev/tessera). The RFC 8785 test vectors come from [cyberphone/json-canonicalization](https://github.com/cyberphone/json-canonicalization) (Apache-2.0). See NOTICE for attribution.
