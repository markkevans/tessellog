# WIP: phase 8, the remaining comparison items

## Current step

Step 8.5: the witness's `sign-subtree` endpoint and client.

## Status

🔴 RED - reading tlog-witness v1.1.0 and transparency-dev/witness's SignSubtree

## Completed

- [x] Step 8.1: mixed-order keys and torsion in R refused (Wycheproof + crafted vector), ADR 12 amendment.
- [x] Step 8.2: `@tessellog/audit-trail/strands` (`recordAgent`, optional Strands peer, pack-smoke type check).
- [x] Step 8.3: "Verify a proof" docs page (`docs/verifier/check.ts`, Go tlog-proof vector).
- [x] Step 8.4: subtree consistency proofs in core (torchwood v0.11.0 accumulated digest).
- [ ] Step 8.5 ← current

## Blockers

None.

## Next action

Write the first failing test for `sign-subtree` request parsing.
