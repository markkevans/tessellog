# @tessellog/audit-trail

## 0.7.0

### Minor Changes

- 6eb2d4c: New package: `@tessellog/audit-trail`, a tamper-evident audit trail on a log. Records stay in your own store, and the log holds only salted commitments, each signed by the actor who made the event. `exportSession` writes an evidence file with offline proofs, and `auditEvidence` checks it offline: that every event matches its record, was signed by its actor and is in the log, that none is missing or repeated, and that the witness policy is met. The evidence format relies on tlog proofs, so it is experimental. It was the core of the `agent-audit` example.

### Patch Changes

- @tessellog/core@0.7.0
