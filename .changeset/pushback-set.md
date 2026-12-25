---
"@tessellog/appender": patch
---

Pushback no longer copies its list of acknowledged entries on every `add`. With thousands of entries in flight, that copy took nearly half the CPU time spent appending.
