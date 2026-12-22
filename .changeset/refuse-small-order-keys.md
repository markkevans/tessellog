---
"@tessellog/core": minor
---

`parseVerifierKey`, `parseCosignerVerifierKey` and `cosignatureVerifierKeyFrom` refuse an Ed25519 public key of small order or with a non-canonical encoding. Under such a key some signatures verify over any message. Verification already refused those signatures; the key is now refused when it is parsed, with an error that names it.
