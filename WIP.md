# WIP: phase 9, fixing the slop audit

## Current step

Step 4 of 20: the audit trail's object store reads and forgets every event despite gaps or a partial delete.

## Status

⏸️ WAITING - step 4 awaiting commit approval

## Completed

- [x] Step 1: stored bundles must hold exactly their width (appender).
- [x] Step 2: CLI commands release what they opened when they fail.
- [x] Step 3: POSIX lock keyed on the resolved path, and a race-free takeover.
- [ ] Step 4 ← current

## Blockers

None.

## Next action

Commit step 4, then step 5: appender low bugs (`collectGarbage` in the driver check, `unpublishedEntries` never negative, `awaitPublication` removes its abort listener, overlapping batches named as such).
