---
"@tessellog/core": minor
---

Subtree consistency proofs (experimental), from draft-ietf-plants-merkle-tree-certs §4: `isValidSubtree`, `subtreeConsistencyProof` (from leaves), `subtreeConsistencyProofFromTiles` and `verifySubtreeConsistency`. A subtree consistency proof shows that a tree contains the subtree `[start, end)`; tlog-mirror and witness subtree signing use them. They build the same proofs as Go's `filippo.io/torchwood` for every valid subtree of trees up to 130 leaves. The draft may change, so these may change in a minor release.
