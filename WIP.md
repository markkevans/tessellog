# WIP: phase 8, the remaining comparison items

## Current step

Step 8.7: the log pushes to mirrors.

## Status

🔴 RED - step 8.7 part 2 (appender `mirrors` option)

## Completed

- [x] Step 8.1: mixed-order keys and torsion in R refused (Wycheproof + crafted vector), ADR 12 amendment.
- [x] Step 8.2: `@tessellog/audit-trail/strands` (`recordAgent`, optional Strands peer, pack-smoke type check).
- [x] Step 8.3: "Verify a proof" docs page (`docs/verifier/check.ts`, Go tlog-proof vector).
- [x] Step 8.4: subtree consistency proofs in core (torchwood v0.11.0 accumulated digest).
- [x] Step 8.5: ML-DSA-44 subtree cosignatures in core; witness `sign-subtree` and client `signSubtree`, interop both ways with transparency-dev/witness (ADR 16).
- [x] Step 8.6: tlog-mirror (`createMirror`, tickets, gzip, memory and POSIX stores, `describeMirrorStore`, ADR 17).
- [ ] Step 8.7 ← current (part 1: createMirrorClient; part 2: appender `mirrors` option)

## Blockers

None.

## Next action

Part 2: the appender's `mirrors` option (push after publishing, onError, shutdown), end to end with createMirror, and `bash interop/run.sh`.
