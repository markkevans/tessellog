---
"@tessellog/appender": minor
"@tessellog/driver-posix": patch
"@tessellog/driver-object-store": patch
"@tessellog/driver-conformance": minor
---

A driver that loses a compare-and-swap now rejects with `TreeStateChangedError` (the tree moved on from `fromSize`) or `CheckpointChangedError` (the stored checkpoint isn't `replaces`), both exported from `@tessellog/appender`. The messages are unchanged. The conformance suite checks the error's name as well as its message, so a third-party driver must throw these classes.
