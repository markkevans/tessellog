# WIP: phase 9, fixing the slop audit

## Current step

Step 11 of 20: docs, examples and interop bugs.

## Status

⏸️ WAITING - step 11 awaiting commit approval

## Completed

- [x] Step 1: stored bundles must hold exactly their width (appender).
- [x] Step 2: CLI commands release what they opened when they fail.
- [x] Step 3: POSIX lock keyed on the resolved path, and a race-free takeover.
- [x] Step 4: the object evidence store lists a session's events (`ObjectStore.list`).
- [x] Step 5: appender low bugs.
- [x] Step 6: audit trail low bugs.
- [x] Step 7: CLI low bugs.
- [x] Step 8: client low bugs.
- [x] Step 9: core low bugs.
- [x] Step 10: POSIX witness and mirror stores refuse writes after `close()`.
- [ ] Step 11 ← current

## Blockers

None.

## Next action

Commit step 11, then step 12: slop in core (src and tests).
