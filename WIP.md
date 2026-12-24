# WIP: act on the review

## Current step

Step 1.11 of phase 1: model test of random crash/restart/tamper sequences.

## Status

⏸️ WAITING - step 1.11 awaiting commit approval

## Completed

- [x] Reproduced all seven review findings on 5318b07 (A, B, C, D, E, F, G all fail as described).
- [x] Plan approved.
- [x] Step 1.1: faultyDriver and checkLogInvariants in driver-conformance (8 tests). Committed dbba385.
- [x] Step 1.2: SequencedBatch contract, gap refusal (reproduction G on POSIX), all five drivers updated. Committed 6ed4850.
- [x] Step 1.3: fromSize in IntegrationUpdate; memory, POSIX and object-store drivers refuse stale updates (reproduction A). Committed 62588d3.
- [x] Step 1.4: core rootFromTiles; integrator refuses tiles that don't reproduce the recorded root (reproduction F on POSIX). Committed 7ed7e28.
- [x] Step 1.5: published.ts (storedCheckpoint, requireNotBehind, requireConsistent); publisher checks consistency before every signature; integrator checks the tree isn't behind the stored checkpoint before its first run; requireTile moved to tile-reading.ts. Committed a7711c0.
- [x] Step 1.6: ObjectStore.replace (memory, S3 If-Match/If-None-Match, R2 onlyIf etagMatches/etagDoesNotMatch *); writeCheckpoint(checkpoint, replaces) refuses a changed checkpoint on every driver; publisher passes what it last saw. Committed b1cea68.
- [x] Step 1.7: DynamoDB reserve retries at most reserveAttempts (8) times with doubling backoff from reserveBackoffMs (20 ms, capped at 1 s). Committed e8529ed.
- [x] Step 1.8: POSIX files.write syncs the file's directory and the parents of any directories it created, after the rename and before acknowledging. Committed 1de4659.
- [x] Step 1.9: files.writeOnce (hard link, EEXIST compares content); tiles and bundles never replaced with different content. Committed cc0c331.
- [x] Step 1.10: lock holds `PID HOST`; a dead process's lock on the same host is taken over; live, other-host and unreadable locks are refused with specific messages. Committed 3ea4b97.
- [x] Step 1.11: driver-posix/test/model.test.ts, 10 memory + 4 POSIX seeds run concurrently (~7 s); verified it fails (11/14) when the tamper defences are disabled. Fixed checkLogInvariants for an empty first checkpoint, which the model found.

## To do at the end of phase 1

- Refresh docs/guides/performance.md: POSIX appends fell from ~10.5–12.8k to ~7k entries/s after directory syncs (step 1.8).

## Blockers

None.

## Next action

Commit step 1.11, then step 1.12: ADR, guides, breaking changeset, performance refresh, CLAUDE.md.
