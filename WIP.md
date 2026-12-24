# WIP: act on the review

## Current step

Step 1.3 of phase 1: IntegrationUpdate carries fromSize; drivers compare against it.

## Status

⏸️ WAITING - step 1.3 awaiting commit approval

## Completed

- [x] Reproduced all seven review findings on 5318b07 (A, B, C, D, E, F, G all fail as described).
- [x] Plan approved.
- [x] Step 1.1: faultyDriver and checkLogInvariants in driver-conformance (8 tests). Committed dbba385.
- [x] Step 1.2: SequencedBatch contract, gap refusal (reproduction G on POSIX), all five drivers updated. Committed 6ed4850.
- [x] Step 1.3: fromSize in IntegrationUpdate; memory, POSIX and object-store drivers refuse stale updates (reproduction A).

## Blockers

None.

## Next action

Commit step 1.3, then step 1.4: integrator checks stored tiles reproduce the stored root.
