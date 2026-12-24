---
"@tessellog/core": patch
---

`parseTlogProof` no longer reads hash lines by recursion, so a very long proof returns a failure instead of overflowing the stack, and it refuses more than 63 hashes, the most a proof for an index below 2^63 can need.
