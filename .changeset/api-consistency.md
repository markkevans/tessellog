---
"@tessellog/core": minor
---

`decodeBase64` returns a `Result`, like every other decoder, instead of `undefined` for text that isn't canonical base64. `cosignatureVerifierKeyFrom` is renamed `cosignatureVerifierKey`, to match `ed25519VerifierKey` and `rfc6962VerifierKey`.
