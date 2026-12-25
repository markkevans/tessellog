---
"@tessellog/signer-aws-kms": minor
"@tessellog/core": minor
---

`createKmsRFC6962Signer` signs static-CT checkpoints with an ECDSA P-256 key held in AWS KMS (key spec `ECC_NIST_P256`), refusing other key types, key-agreement keys and log names a verifier key would spell differently, and checking every signature KMS returns. Core exports `createRFC6962SignerFrom`, which builds an RFC 6962 signer around any function that signs the tree-head input; `createRFC6962Signer` now uses it.
