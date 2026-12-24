# @tessellog/audit-trail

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
