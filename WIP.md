# WIP: phase 9, fixing the slop audit

## Current step

Step 3 of 20: POSIX lock keyed on the resolved path, and a race-free takeover.

## Status

⏸️ WAITING - step 3 awaiting commit approval

## Completed

- [x] Step 1: stored bundles must hold exactly their width (appender).
- [x] Step 2: CLI commands release what they opened when they fail.
- [ ] Step 3 ← current

## Blockers

None.

## Next action

Commit step 3, then step 4: the audit trail's object store reads and forgets every event despite gaps or a partial delete.
