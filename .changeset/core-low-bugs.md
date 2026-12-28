---
"@tessellog/core": patch
---

`inclusionProofFromTiles` refuses a negative leaf index instead of returning leaf 0's proof. `rfc6962VerifierKey` refuses a public key that isn't a P-256 SubjectPublicKeyInfo, such as the bare 65-byte point, so it can no longer format a verifier key that every reader rejects. `formatTlogProof` refuses more than 63 hashes, which `parseTlogProof` would refuse. An ML-DSA-44 cosigner whose name is over 255 bytes now fails with `the cosigner name NAME is over 255 bytes` from both `sign` and `signSubtree`, instead of blaming the log's name or the checkpoint.
