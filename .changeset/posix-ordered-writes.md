---
"@tessellog/driver-posix": patch
---

`add` resolves sooner on the POSIX driver: a batch and the next-index mark are now written and flushed side by side, and the mark is only made visible once the batch is safely on disk. On the benchmark machine a quiet log's `add` went from 21 ms to 16 ms.
