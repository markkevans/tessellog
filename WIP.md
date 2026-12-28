# WIP: phase 9, fixing the slop audit

## Current step

Step 7 of 20: CLI low bugs.

## Status

⏸️ WAITING - step 7 awaiting commit approval

## Completed

- [x] Step 1: stored bundles must hold exactly their width (appender).
- [x] Step 2: CLI commands release what they opened when they fail.
- [x] Step 3: POSIX lock keyed on the resolved path, and a race-free takeover.
- [x] Step 4: the object evidence store lists a session's events (`ObjectStore.list`).
- [x] Step 5: appender low bugs.
- [x] Step 6: audit trail low bugs.
- [ ] Step 7 ← current

## Blockers

None.

## Next action

Commit step 7, then step 8: client low bugs (trust store lock takeover race, missing directory reported as such, stored checkpoint keeps the log's signature order).
