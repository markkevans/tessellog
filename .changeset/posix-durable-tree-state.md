---
"@tessellog/driver-posix": patch
---

The POSIX driver reports a new tree size only once `.state/tree` is on disk. Before, it reported the size while the file was still being written, and kept reporting it if the write failed, so the appender could sign a checkpoint for a tree a restart wouldn't find, and the log then refused to start ("the tree … is behind the published checkpoint").
