---
"@tessellog/witness": patch
---

The witness and mirror share one request-size cap, one guard that reports a failure and answers 500, one add-checkpoint request body, one check of a peer's cosignature and one split of an upload into 256-entry packages, instead of a copy each. The mirror uses core's tile width, hash size and entry bundle encoding.
