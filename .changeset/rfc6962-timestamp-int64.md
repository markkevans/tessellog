---
"@tessellog/core": patch
---

RFC 6962 tree-head verifiers refuse a signature timestamped beyond the largest int64, as Go's `transparency-dev/formats` verifier does.
