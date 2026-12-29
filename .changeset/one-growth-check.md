---
"@tessellog/core": minor
"@tessellog/client": patch
"@tessellog/appender": patch
"@tessellog/witness": patch
"@tessellog/driver-conformance": patch
---

`verifyGrowth` and `verifyGrowthFromTiles` (core) check that one tree head grew from another, including that an empty tree has the empty root. The client, the appender, the witness and `checkLogInvariants` all use them. The client, the appender and `checkLogInvariants` used to accept an empty checkpoint with any root.
