# WIP: phase 9, fixing the slop audit

## Current step

Step 3 of 20: POSIX lock keyed on the resolved path, and a race-free takeover.

## Status

🔴 RED - step 3

## Completed

- [x] Step 1: stored bundles must hold exactly their width (appender).
- [x] Step 2: CLI commands release what they opened when they fail.
- [ ] Step 3 ← current

## Blockers

None.

## Next action

Write failing tests for the POSIX lock: same process via another spelling of the path, and two openers taking over a dead writer's lock.
