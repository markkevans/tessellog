---
"@tessellog/appender": patch
"@tessellog/driver-object-store": patch
---

The POSIX and object-store drivers record garbage collection in one format, a decimal size and a newline (`3\n`), written by `formatCollectedSize` and read by `parseCollectedSize`, both exported from `@tessellog/appender`. The object-store driver used to write the size without a newline; a marker in that form is now reported as corrupt, so delete it to collect partial tiles from the start.
