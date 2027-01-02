# @tessellog/audit-trail

## 0.14.0

### Minor Changes

- 3652e20: The file and object evidence stores record their format (ADR 19): `tessellog evidence format 1` in `.format` at the store's root or prefix, a name no session can take. `createFileEvidenceStore` and `createObjectEvidenceStore` now return a promise. A stored event's fields are now always written in the same order, with `index` last as the recorder writes them, so an event saved again from a read is stored in the same bytes.
- 1997bf6: Experimental features, which follow standards that are still drafts, are now imported from `/experimental` paths (ADR 18): offline proofs and subtree proofs and keys from `@tessellog/core/experimental`, mirrors from `@tessellog/witness/experimental`, `@tessellog/driver-posix/experimental` and `@tessellog/driver-conformance/experimental`, audit evidence from `@tessellog/audit-trail/experimental`, and the release library from `@tessellog/cli/experimental`. `AuditEvent` is no longer exported. The API reference now documents audit-trail's `/node` and `/strands` as well. See UPGRADING.md for each name.
- 496c88a: Helpers that tessellog's packages share with each other have moved out of the main entry points into `@tessellog/core/internal` and `@tessellog/appender/internal`, which make no promise between releases (ADR 18). `partialBundlesPrefix`, `partialTilesPrefix` and `sameKey` are removed. The object-store contracts, `LeaseLostError` and `createMemoryCoordinator` are exported only from `@tessellog/driver-object-store`, and `BundleAddress` only from `@tessellog/core`. audit-trail's sealing steps and the CLI's `runCli` are no longer exported. See UPGRADING.md for each name.
- ace05af: `LogClient.tlogProof` and `tlogProofs` move to `createTlogProofMaker(options)` in `@tessellog/client/experimental`, which takes the same options as `createLogClient` and makes one proof (`make`) or several against one checkpoint (`makeAll`), so nothing experimental is left on `LogClient` (ADR 18). `exportSession` takes the maker as `proofs`, and `publishRelease` takes it as `proofs` alongside `client`.

### Patch Changes

- Updated dependencies [695138c]
- Updated dependencies [3ee144c]
- Updated dependencies [1997bf6]
- Updated dependencies [496c88a]
- Updated dependencies [45a771b]
- Updated dependencies [a4a09eb]
  - @tessellog/core@0.14.0

## 0.13.2

### Patch Changes

- @tessellog/core@0.13.2

## 0.13.1

### Patch Changes

- @tessellog/core@0.13.1

## 0.13.0

### Minor Changes

- 2b2d785: `EvidenceObjects` now needs `create`, as every `ObjectStore` has, and the object evidence store saves an event with it. Two writers saving the same event at once can no longer both succeed: the second is refused with `session … already has event …`. The file evidence store refuses an event it already holds with that same `RangeError`, instead of the file system's `EEXIST`, so all three stores fail the same way.

### Patch Changes

- 541c064: `auditEvidence` reports evidence proven against two different trees of the same size as `the log signed 2 different trees of size N, so it has shown different readers different logs`, instead of asking for the evidence to be exported again. The file store's `read` returns `undefined` for a session that holds no events, as the other stores do, so a session whose first add failed can be started again. The file store syncs every folder it creates, and the one that holds them. `record` resolves once its event is saved, even if clearing the pending copy fails, so the session's numbering carries on rather than every later record failing.
- 357916e: `ObjectStore` has a new method, `list(prefix)`, which returns every key under a prefix in order, across as many pages as the store needs. The S3, R2 and memory object stores implement it, `R2BucketLike` gains `list`, and `describeObjectStore` checks it. The audit trail's object evidence store uses it: `read` and `forget` used to stop at the first missing sequence number, so a gap in a session's numbering, or a `forget` that stopped part-way, hid every later event and left its record and salt behind. The evidence bucket now needs list permission (`s3:ListBucket` on S3).
- Updated dependencies [6d0f4c2]
- Updated dependencies [4524a57]
- Updated dependencies [0f24c6a]
- Updated dependencies [061cb7b]
- Updated dependencies [5e7106f]
- Updated dependencies [238769f]
- Updated dependencies [02e625e]
- Updated dependencies [0c00692]
  - @tessellog/core@0.13.0

## 0.12.0

### Minor Changes

- a0a9d8f: `recordAgent({ agent, session })`, from the new `@tessellog/audit-trail/strands` entry, records an AWS Strands agent into an audit trail as it works: each prompt, model reply, tool call and tool result, in order. `@strands-agents/sdk` (1.29 or later) is an optional peer dependency, so the main entry doesn't need it.

### Patch Changes

- Updated dependencies [96173b4]
- Updated dependencies [b8aae22]
- Updated dependencies [598f087]
- Updated dependencies [e885c33]
- Updated dependencies [b648be5]
  - @tessellog/core@0.12.0

## 0.11.0

### Minor Changes

- 0544a11: When the add behind `record` rejects, the recorder clears the pending event, so `resumeSession` no longer adds an event the caller was told had failed. A pending event is still finished after the process stops part-way through. A verified audit of a session with no closing event now says so: "…, but the session has no closing event, so later events may have been left out". The file evidence store writes each file to a synced temporary file and renames or links it into place, so a power cut can't leave a truncated event or pending file.

### Patch Changes

- f8b3bad: `JsonValueSchema`, and so `sealEvent`, refuse content with a key named `__proto__`, which used to be dropped from the sealed record without a word, and content that contains itself. `sealEvent` reports an invalid event as a `RangeError` naming each problem, and opening a record with such a key reports it rather than "record is not canonical JSON".
- 2a63465: Reading a request body, an object store's evidence and DynamoDB pages no longer copies an array on every step. A full-size entry sent one byte at a time used to cost a server several seconds of CPU per request; it now takes milliseconds.
- 9590c57: Errors thrown or rejected with something other than an `Error`, such as a custom `fetch` rejecting with a string, are now reported by what they were rather than as "undefined"; core exports `messageOf`. `openSealedEvent` and `auditEvidence` try every key given for an actor, so evidence signed after a key rotation verifies when the auditor holds both keys.
- ff5de09: `verifyInclusion` and `verifyConsistency` refuse negative indices and sizes, and proof hashes that aren't 32 bytes. `auditEvidence` reports a gap in a session's numbering as a range ("missing events 5 to 9") found by sorting, instead of counting through every number up to the highest: forged evidence with an event numbered in the billions used to run the auditor out of memory.
- Updated dependencies [c3a8dcd]
- Updated dependencies [3f97686]
- Updated dependencies [0544a11]
- Updated dependencies [3230477]
- Updated dependencies [19a2bdb]
- Updated dependencies [b9d4a01]
- Updated dependencies [0544a11]
- Updated dependencies [e6bc556]
- Updated dependencies [9590c57]
- Updated dependencies [61ae5b4]
- Updated dependencies [3c5cf53]
- Updated dependencies [ffd9f46]
- Updated dependencies [ff5de09]
  - @tessellog/core@0.11.0

## 0.10.0

### Minor Changes

- a04b0b7: Recording survives failures. A failed `add` no longer leaves a permanent gap: the next event reuses the number. Each event is saved as pending before its commitment goes to the log, and `resumeSession` finishes an event that was interrupted part-way through, so a crash can't leave a commitment in the log with no record to open it.
  
  **Breaking for custom evidence stores:** `EvidenceStore` has three new methods, `savePending`, `readPending` and `clearPending`, and `forget` must also forget the pending event. The memory, file and object stores implement them.
- d466dbe: `LogClient.tlogProofs({ indices })` makes several offline proofs against one checkpoint. `exportSession` uses it, so every event in an evidence file is proven against the same checkpoint, and `auditEvidence` fails evidence whose events were proven against different checkpoints, which an offline auditor can't tell apart from two versions of the log. `ProofMaker` now has `tlogProofs` instead of `tlogProof`.

### Patch Changes

- Updated dependencies [b44c21f]
  - @tessellog/core@0.10.0

## 0.9.0

### Patch Changes

- dda608f: More tests, found by mutation testing, and a documented limit: an audit can't tell that events were left off the end of a session, so close each session with a final event.
- @tessellog/core@0.9.0

## 0.8.0

### Minor Changes

- 36538a0: `createObjectEvidenceStore({ objects, prefix })` keeps evidence in object storage, such as S3 (`createS3ObjectStore`) or R2 (`createR2ObjectStore`), one object per event. `resumeSession(id)` carries on a session after a restart, numbering new events after the last one stored, so a long-running service keeps one unbroken session.

### Patch Changes

- @tessellog/core@0.8.0

## 0.7.0

### Minor Changes

- 6eb2d4c: New package: `@tessellog/audit-trail`, a tamper-evident audit trail on a log. Records stay in your own store, and the log holds only salted commitments, each signed by the actor who made the event. `exportSession` writes an evidence file with offline proofs, and `auditEvidence` checks it offline: that every event matches its record, was signed by its actor and is in the log, that none is missing or repeated, and that the witness policy is met. The evidence format relies on tlog proofs, so it is experimental. It was the core of the `agent-audit` example.

### Patch Changes

- @tessellog/core@0.7.0
