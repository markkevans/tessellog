---
"@tessellog/core": patch
"@tessellog/appender": patch
"@tessellog/driver-posix": patch
"@tessellog/driver-object-store": patch
---

Garbage collection deletes partial entry bundles at the driver's own `entriesPath`, so static-CT data tiles (`tile/data/…`) are collected too. `partialPathsOf`, `partialPrefixesOf` and `partialBundlesPrefix` take an optional entries path. A damaged `.state/gc`, or one ahead of the size being collected, no longer fails with a bare `SyntaxError` or `RangeError`: integrated sequencing state is still cleared, then collection reports the problem and how to fix it. The POSIX antispam store ignores hidden files such as `.DS_Store` in its segments folder and refuses any other file it doesn't recognise.
