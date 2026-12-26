---
"@tessellog/core": minor
"@tessellog/client": patch
"@tessellog/appender": patch
"@tessellog/cli": patch
---

`equalBytes(a, b)` compares two byte arrays, and `fromHex(hex)` decodes lowercase hex into bytes, returning a `Result`. The client, the appender's `sameContent` and core's proof checks use `equalBytes`, and `tessellog proof verify --leaf-hash` uses `fromHex`.
