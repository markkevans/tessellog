# WIP: phase 8, the remaining comparison items

## Current step

Step 8.6: the tlog-mirror server and its store.

## Status

🔴 RED - starting step 8.6

## Completed

- [x] Step 8.1: mixed-order keys and torsion in R refused (Wycheproof + crafted vector), ADR 12 amendment.
- [x] Step 8.2: `@tessellog/audit-trail/strands` (`recordAgent`, optional Strands peer, pack-smoke type check).
- [x] Step 8.3: "Verify a proof" docs page (`docs/verifier/check.ts`, Go tlog-proof vector).
- [x] Step 8.4: subtree consistency proofs in core (torchwood v0.11.0 accumulated digest).
- [x] Step 8.5: ML-DSA-44 subtree cosignatures in core; witness `sign-subtree` and client `signSubtree`, interop both ways with transparency-dev/witness (ADR 16).
- [ ] Step 8.6 ← current

## Blockers

None.

## Next action

Write the first failing test for the mirror server.
