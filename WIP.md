# WIP: phase 9, fixing the slop audit

## Current step

Step 10 of 20: POSIX witness and mirror stores refuse writes after `close()`.

## Status

⏸️ WAITING - step 10 awaiting commit approval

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
- [ ] Step 10 ← current

## Blockers

None.

## Next action

Commit step 10, then step 11: docs, examples and interop bugs (key-directory watch guard, web-app-audit session retry, snippet sync document list, demo cleanup, scoped `pkill`).
