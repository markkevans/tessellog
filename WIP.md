# WIP: phase 9, fixing the slop audit

## Current step

Step 5 of 20: appender low bugs.

## Status

⏸️ WAITING - step 5 awaiting commit approval

## Completed

- [x] Step 1: stored bundles must hold exactly their width (appender).
- [x] Step 2: CLI commands release what they opened when they fail.
- [x] Step 3: POSIX lock keyed on the resolved path, and a race-free takeover.
- [x] Step 4: the object evidence store lists a session's events (`ObjectStore.list`).
- [ ] Step 5 ← current

## Blockers

None.

## Next action

Commit step 5, then step 6: audit trail low bugs (file store `read` of an empty session, recorder after a failed `clearPending`, split view named in the audit, file store syncs every created directory).
