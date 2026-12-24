---
"@tessellog/signer-aws-kms": minor
"@tessellog/core": minor
---

New package `@tessellog/signer-aws-kms`: `createKmsSigner` signs checkpoints with an Ed25519 key held in AWS KMS (key spec `ECC_NIST_EDWARDS25519`), so the log's private key never reaches the writer. It refuses keys of any other type and checks every signature KMS returns. Core exports `ed25519VerifierKey`, which formats a verifier key from a name and a raw Ed25519 public key.
