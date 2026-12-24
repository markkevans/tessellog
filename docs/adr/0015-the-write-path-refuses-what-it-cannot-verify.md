# 15. The write path refuses what it can't verify

- Status: accepted
- Date: 2026-12-24
- Amends: [ADR 5](./0005-log-driver-contract.md) and [ADR 8](./0008-cloud-drivers.md)

## Context

An independent review of tessellog at version 0.9 found that the side that produces the log trusted its own storage too much. The verification side was sound, but four ordinary faults could make the log's own key sign a history that disagreed with what it had told callers or published before:

- a lost sequenced batch, which silently moved every later entry to a different index;
- a power cut, because POSIX writes never synced their directories;
- altered storage, which the appender extended and signed without checking;
- a stale integration, which the object-store driver accepted because its compare-and-swap re-read the size at write time.

It also found unconditional checkpoint writes, an unbounded retry loop in DynamoDB sequencing, and a POSIX lock that outlived a crash. Every one of these sat in code with 100% coverage. A log that offers tamper evidence must stop and refuse in these cases, not carry on.

## Decision

The appender signs only what it has just verified, and the driver contract carries enough for it and the drivers to check.

**Contract changes (breaking for third-party drivers)**
- `readSequenced(fromIndex)` returns `SequencedBatch` values, `{ firstIndex, entries }`, instead of bare entries. Drivers report what they stored. The integrator works out each entry's index and refuses to integrate unless they run on from the tree size with no gap or overlap.
- `IntegrationUpdate` carries `fromSize`, the size it was computed from. Drivers advance the tree state only from that size, and refuse otherwise. The object-store driver passes it to `Coordinator.advanceTreeState` rather than re-reading.
- `writeCheckpoint(checkpoint, replaces)` writes only if storage still holds `replaces` (or no checkpoint, when it is `undefined`).
- `ObjectStore` gains `replace(key, data, expected)`, a conditional write: `If-Match` or `If-None-Match: *` on S3, `onlyIf` with `etagMatches` or `etagDoesNotMatch: "*"` on R2.

**Refusals in the appender**
- Before each integration, the stored tiles must reproduce the tree state's recorded root (`rootFromTiles` in core).
- Before its first integration, the tree must not be behind the stored checkpoint, so a restore from an older backup can't overwrite published bundles.
- Before each signature, the new tree must be provably consistent with the last published checkpoint, or the one in storage on the first publish. A stored checkpoint for another origin, or one that can't be parsed, is refused. The appender reads it without checking its signature: it has no public key, and a planted checkpoint can only make it refuse, never sign something wrong.

**Drivers**
- POSIX syncs a file's directory, and the parent of any directory it created, before acknowledging a write. Tiles and bundles are written create-only, by hard link: identical content is accepted as a replayed crash, different content is refused.
- The POSIX lock records `PID HOST`. A lock left by a process that is no longer running on the same computer is taken over; a live process, another computer or an unreadable lock is refused.
- DynamoDB sequencing retries a lost race at most `reserveAttempts` times with doubling backoff.

**Testing**
- `@tessellog/driver-conformance` exports `faultyDriver` and `checkLogInvariants`, and every driver passes conformance cases for gaps, stale integrations, conditional checkpoints and `replace`.
- A seeded model test runs random crashes, restarts and tampering against the invariants: every acknowledged entry verifies at its index, published checkpoints are consistent, and the published size never shrinks.

## Consequences

- Third-party drivers must implement the new contract. The conformance suite tells them where they fall short.
- A damaged or rolled-back log now stops publishing with a message saying why, and stays stopped until someone repairs it. That is the point: the alternative was signing a fork.
- Directory syncs cost throughput on POSIX: appends on a laptop fell from about 11,000 to about 7,000 entries a second. The appender batches up to 256 entries per write, so the cost is per batch.
- Two processes taking over the same stale POSIX lock at the same moment can still both succeed in a narrow window. Node has no `flock`; this is documented rather than solved.
- Conditional writes rely on the storage service honouring them. Floci and Miniflare do; real S3 and R2 do, but this is not yet tested against them.
