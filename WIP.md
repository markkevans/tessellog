# WIP: phase 9, fixing the slop audit

## Current step

Step 16 of 20: slop in audit trail.

## Status

⏸️ WAITING - step 16 awaiting commit approval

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
- [x] Step 13: slop in client.
- [x] Step 14: slop in appender.
- [x] Step 15: slop in witness.
- [ ] Step 16 ← current

## Blockers

None.

## Next action

Commit step 16, then step 17: slop in CLI.
