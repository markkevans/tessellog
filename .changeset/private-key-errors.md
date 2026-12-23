---
"@tessellog/core": patch
---

Errors from `parseSignerKey` and `parseCosignerKey` no longer repeat a malformed private key, so they are safe to log. They now say `malformed signer key`.
