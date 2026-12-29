---
"@tessellog/client": minor
"@tessellog/cli": patch
---

A monitor's `Poll` says whether the log served a checkpoint older than the one it trusts: `stale: true`, with the `served` checkpoint, or `stale: false`. `tessellog monitor` prints a warning when it is stale, so a log or mirror that has stopped growing or gone back is visible.
