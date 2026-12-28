# WIP: phase 9, fixing the slop audit

## Current step

Step 8 of 20: client low bugs.

## Status

⏸️ WAITING - step 8 awaiting commit approval

## Completed

- [x] Step 1: stored bundles must hold exactly their width (appender).
- [x] Step 2: CLI commands release what they opened when they fail.
- [x] Step 3: POSIX lock keyed on the resolved path, and a race-free takeover.
- [x] Step 4: the object evidence store lists a session's events (`ObjectStore.list`).
- [x] Step 5: appender low bugs.
- [x] Step 6: audit trail low bugs.
- [x] Step 7: CLI low bugs.
- [ ] Step 8 ← current

## Blockers

None.

## Next action

Commit step 8, then step 9: core low bugs (negative leaf index, ML-DSA cosigner name length message, `rfc6962VerifierKey` checks the key, `formatTlogProof` refuses what `parseTlogProof` would).
