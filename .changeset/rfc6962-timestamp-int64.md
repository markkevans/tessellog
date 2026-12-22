---
"@tessellog/core": patch
---

RFC 6962 tree-head verifiers refuse a signature whose timestamp is beyond the largest int64 (2^63 − 1 milliseconds).
