# The audit-trail evidence format

`@tessellog/audit-trail` records what an actor did, such as an AI agent or a user of a web app, as events in a transparency log. This page describes the bytes involved, so that evidence can be checked without tessellog, in any language. [An audit trail for an AI agent](./agent-audit.md) shows how to use the library.

> **Experimental.** The evidence bundle carries offline proofs, whose standard ([tlog-proof](https://c2sp.org/tlog-proof)) is still a draft, so the bundle format may change in a minor release. The event record, the commitment and the attestation below are fixed: every log written so far depends on them.

## An event

An event is a JSON object with exactly these members:

| Member | Value |
|---|---|
| `actor` | the actor's name: a non-empty string, equal to the name of the key that signs for it |
| `session` | the session it belongs to: 1 to 128 letters, digits, `.`, `-` or `_`, starting with a letter or digit |
| `sequence` | its position in the session, a whole number counting from 0 |
| `time` | when it happened, as an ISO 8601 time in UTC ending in `Z`, such as `2026-12-28T10:15:00.000Z` |
| `kind` | what happened: a non-empty string, such as `prompt` or `tool_call` |
| `content` | any JSON value, except that no object may have a key named `__proto__` |

The **record** is the event serialised as [RFC 8785](https://www.rfc-editor.org/rfc/rfc8785) canonical JSON, so the same event always gives the same bytes.

## The commitment

Each event has its own **salt**: 16 random bytes. The **commitment** is

```
SHA-256( "tessellog/audit-trail/v1" ‖ 0x00 ‖ salt ‖ record )
```

with the label and the record as UTF-8. The commitment, 32 bytes, is the entry added to the log. The record and the salt never go into the log, so the log reveals nothing about the event, and the salt stops anyone confirming a guess at its contents by hashing the guess.

## The attestation

The actor signs the commitment. The **attestation** is a [signed note](https://c2sp.org/signed-note) whose text is

```
tessellog/audit-trail/v1
<the commitment, as base64>
```

each line ending in a newline, signed by the actor's key. That key's name must be the event's `actor`. The attestation shows who made the event; the log shows when it was published, and that it hasn't been changed or removed since.

## Closing a session

The last event of a finished session has the `kind` `session_closed`, and its `content` is an object whose `events` member is the number of events in the session, the closing event included. Without it, nothing shows whether events were left off the end.

## The evidence bundle

An **evidence bundle** is a JSON object with exactly these members:

| Member | Value |
|---|---|
| `format` | `tessellog/audit-trail/evidence/v1` |
| `session` | the session |
| `events` | a list, each with exactly `record` (the record, as a string), `salt` (the salt, as canonical base64 with padding), `attestation` (the signed note, as a string) and `proof` (a tlog proof of the commitment, as a string) |

Each proof is a [tlog proof](https://c2sp.org/tlog-proof) for the leaf whose hash is the RFC 6962 leaf hash of the commitment. `exportSession` makes every proof in a bundle against the same checkpoint.

## Checking a bundle

`auditEvidence` checks a bundle as follows, and any other checker should do the same. Given the log's key and the actors' keys, and optionally a witness policy, for each event it checks that:
1. the record is the canonical JSON of an event as described above, and the salt is 16 bytes of canonical base64;
2. the attestation is signed by the key named by the event's `actor`, and its text holds the commitment of this record and salt;
3. the event belongs to the bundle's session;
4. the proof shows the commitment in the log, under a checkpoint signed by the log's key, and cosigned as the witness policy requires.

Then, across the session, it checks that:
- the sequence numbers run from 0 without a gap, and none repeats;
- a closing event, if there is one, comes last and counts the events correctly (a checker can also require one);
- all the proofs use the same checkpoint. Two different trees of the same size mean the log has shown different readers different histories.

The result is *verified*, *failed* (something is proven wrong), or *incomplete* (everything verifies except that a checkpoint doesn't meet the witness policy). `tessellog audit` reports the same three results as exit codes 0, 1 and 2.
