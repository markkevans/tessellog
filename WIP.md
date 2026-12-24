# WIP: act on the review

## Current step

Step 1.2 of phase 1: readSequenced returns batches; the integrator refuses gaps.

## Status

⏸️ WAITING - step 1.2 awaiting commit approval

## Completed

- [x] Reproduced all seven review findings on 5318b07 (A, B, C, D, E, F, G all fail as described).
- [x] Plan approved.
- [x] Step 1.1: faultyDriver and checkLogInvariants in driver-conformance (8 tests). Committed dbba385.
- [x] Step 1.2: SequencedBatch contract, gap refusal (reproduction G on POSIX), all five drivers updated.

## Blockers

None.

## Next action

Commit step 1.2, then step 1.3: IntegrationUpdate carries fromSize; drivers compare against it.
