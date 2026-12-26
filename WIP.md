# WIP: phase 8, the remaining comparison items

## Current step

Step 8.3: a browser verifier on the docs site.

## Status

🔴 RED - writing the verifier logic's first test

## Completed

- [x] Step 8.1: mixed-order keys and torsion in R refused (Wycheproof + crafted vector), ADR 12 amendment.
- [x] Step 8.2: `@tessellog/audit-trail/strands` (`recordAgent`, optional Strands peer, pack-smoke type check).
- [ ] Step 8.3 ← current

## Blockers

None.

## Next action

Write the first failing test for `docs/verifier` (verify a `.tlog-proof` against a key).
