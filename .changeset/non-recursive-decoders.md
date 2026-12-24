---
"@tessellog/core": minor
"@tessellog/driver-posix": patch
"@tessellog/driver-object-store": patch
---

Entry bundles and sequenced batches are decoded without recursion, so a batch of very many entries no longer overflows the stack and leaves a log unable to restart. Core exports `splitLengthPrefixed`, the one decoder they now share.
