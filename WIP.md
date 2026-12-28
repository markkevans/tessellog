# WIP: phase 8, the remaining comparison items

## Current step

Step 8.8: `tessellog mirror`, interop and docs.

## Status

🔴 RED - end of phase 8: merging learnings (step 8.8 complete)

## Completed

- [x] Step 8.1: mixed-order keys and torsion in R refused (Wycheproof + crafted vector), ADR 12 amendment.
- [x] Step 8.2: `@tessellog/audit-trail/strands` (`recordAgent`, optional Strands peer, pack-smoke type check).
- [x] Step 8.3: "Verify a proof" docs page (`docs/verifier/check.ts`, Go tlog-proof vector).
- [x] Step 8.4: subtree consistency proofs in core (torchwood v0.11.0 accumulated digest).
- [x] Step 8.5: ML-DSA-44 subtree cosignatures in core; witness `sign-subtree` and client `signSubtree`, interop both ways with transparency-dev/witness (ADR 16).
- [x] Step 8.6: tlog-mirror (`createMirror`, tickets, gzip, memory and POSIX stores, `describeMirrorStore`, ADR 17).
- [x] Step 8.7: `createMirrorClient` and the appender's `mirroring` option.
- [x] Step 8.8: `tessellog mirror` and `serve --mirror`, Sunlight interop, guides and pack-smoke.

## Blockers

None.

## Next action

End phase 8: merge LEARNINGS into CLAUDE.md and the ADRs, delete PLAN.md, WIP.md and LEARNINGS.md, then release 0.12.0.
