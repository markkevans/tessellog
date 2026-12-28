---
"@tessellog/appender": patch
---

The appender refuses a driver without `collectGarbage` when it starts, rather than reporting an error from every garbage-collection run. `status().unpublishedEntries` is no longer negative when this process has published a checkpoint but never integrated. `awaitPublication` removes its listener from the caller's signal once the wait is over, so a long-lived signal no longer collects one per call. Overlapping sequenced batches are reported as `sequenced batches overlap: index N is stored more than once`, not as missing entries.
