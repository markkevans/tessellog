---
"@tessellog/driver-posix": minor
---

Sequenced batches carry their entry count and a SHA-256 of their entries, checked when the log opens, and a batch with no entries is corrupt. The next index is recorded in `.state/next` and is never below the tree size, so a deleted or emptied batch file can no longer make the log hand out an index twice. Batches written by older versions are still read. Hidden files such as `.DS_Store` in `.state/sequenced` are ignored, and other unexpected files stop the driver opening instead of being misread. `sequence([])` no longer writes a file. On the POSIX benchmark the extra write costs about 8% of throughput.
