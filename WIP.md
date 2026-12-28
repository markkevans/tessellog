# WIP: phase 9, fixing the slop audit

## Current step

Step 13 of 20: slop in client.

## Status

⏸️ WAITING - step 13 awaiting commit approval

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
- [x] Step 11: docs, examples and interop bugs.
- [x] Step 12: slop in core.
- [ ] Step 13 ← current

## Blockers

None.

## Next action

Commit step 13, then step 14: slop in appender.
