---
"@tessellog/core": minor
---

ML-DSA-44 subtree cosignatures (c2sp.org/tlog-cosignature): `parseSubtreeCosignerKey` returns a cosigner that can also `signSubtree`, and `parseSubtreeVerifierKey` a verifier with `verifySubtree`. A subtree cosignature covers a log's subtree `[start, end)` and its hash, with a zero timestamp; it is the raw ML-DSA-44 signature a witness's `sign-subtree` endpoint returns. Both refuse Ed25519 keys, which can't sign subtrees. Go's subtree cosignatures (transparency-dev/formats) verify.
