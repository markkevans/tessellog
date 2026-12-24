# WIP: act on the review

## Current step

Step 1.4 of phase 1: integrator checks stored tiles reproduce the recorded root.

## Status

⏸️ WAITING - step 1.4 awaiting commit approval

## Completed

- [x] Reproduced all seven review findings on 5318b07 (A, B, C, D, E, F, G all fail as described).
- [x] Plan approved.
- [x] Step 1.1: faultyDriver and checkLogInvariants in driver-conformance (8 tests). Committed dbba385.
- [x] Step 1.2: SequencedBatch contract, gap refusal (reproduction G on POSIX), all five drivers updated. Committed 6ed4850.
- [x] Step 1.3: fromSize in IntegrationUpdate; memory, POSIX and object-store drivers refuse stale updates (reproduction A). Committed 62588d3.
- [x] Step 1.4: core rootFromTiles; integrator refuses tiles that don't reproduce the recorded root (reproduction F on POSIX).

## Blockers

None.

## Next action

Commit step 1.4, then step 1.5: publisher checks consistency with the last published checkpoint, before every publish and at start-up.
