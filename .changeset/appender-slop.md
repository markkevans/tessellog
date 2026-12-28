---
"@tessellog/core": minor
"@tessellog/appender": patch
"@tessellog/client": patch
---

Core exports `bundleWidth(index, size)`, the width of entry bundle `index` in a tree of `size` entries. The appender's follower, migration and mirroring, the client's streaming and core's own tile reading all use it instead of their own copies of the rule. `LeaseLostError` no longer takes a message, since its message never varied.
