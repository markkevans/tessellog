# WIP: phase 9, fixing the slop audit

## Current step

Step 2 of 20: CLI commands release the appender, driver and stores when they fail.

## Status

🔴 RED - step 2

## Completed

- [x] Step 1: stored bundles must hold exactly their width (appender).
- [ ] Step 2 ← current

## Blockers

None.

## Next action

Write failing tests: serve on a busy port exits and releases the lock; append with an oversized entry exits; witness and mirror close their stores.
