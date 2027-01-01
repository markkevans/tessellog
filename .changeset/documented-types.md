---
"@tessellog/core": patch
"@tessellog/witness": patch
"@tessellog/signer-aws-kms": patch
"@tessellog/driver-cloudflare": patch
---

Types that public functions take or return are now exported, so the API reference can show them: `Hashes` from core, `PeerOptions` (the options of `createWitnessClient` and `createMirrorClient`) from witness, `KmsSignerOptions` from signer-aws-kms, and `R2PutOptionsLike` from driver-cloudflare.
