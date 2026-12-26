---
"@tessellog/core": patch
---

Ed25519 verifier keys with a torsion component (mixed order) are refused when they are parsed, as small-order keys already were, and a signature whose R has a torsion component no longer verifies. Before, tessellog's cofactored check accepted such a signature, made by the key's owner, which Go's `crypto/ed25519` and OpenSSL refuse; now it gives the same answer as Go on every key it accepts. No honest key or signature is affected. The refusal message now reads "it has small order, a torsion component or a non-canonical encoding".
