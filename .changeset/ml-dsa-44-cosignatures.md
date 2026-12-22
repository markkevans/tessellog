---
"@tessellog/core": minor
---

ML-DSA-44 witness cosignatures (C2SP tlog-cosignature v1.1.0, key type `0x06`), which C2SP recommends for new witnesses. `parseCosignerKey` and `parseCosignerVerifierKey` accept ML-DSA-44 keys in Go's format as well as Ed25519, so witnesses, `tlog-policy` files, clients and `verifyTlogProof` support post-quantum witnesses with no other change. `generateCosignerKey({ name, algorithm: "ml-dsa-44" | "ed25519" })` makes a witness key pair. A cosigner key of an unknown type is now refused with "is not an Ed25519 (0x04) or ML-DSA-44 (0x06) cosignature key". `@tessellog/core` now depends on `@noble/post-quantum`.
