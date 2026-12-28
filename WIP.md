# WIP: phase 9, fixing the slop audit

## Current step

Step 6 of 20: audit trail low bugs.

## Status

⏸️ WAITING - step 6 awaiting commit approval

## Completed

- [x] Step 1: stored bundles must hold exactly their width (appender).
- [x] Step 2: CLI commands release what they opened when they fail.
- [x] Step 3: POSIX lock keyed on the resolved path, and a race-free takeover.
- [x] Step 4: the object evidence store lists a session's events (`ObjectStore.list`).
- [x] Step 5: appender low bugs.
- [ ] Step 6 ← current

## Blockers

None.

## Next action

Commit step 6, then step 7: CLI low bugs (`keygen` checks both files first, `witness` passes `onError`, `wholeNumber` caps timer values).
