---
"@tessellog/appender": patch
---

The appender refuses a stored entry bundle that holds more or fewer entries than its width, when it extends a partial bundle, follows entries for antispam, migrates a log or pushes to a mirror. A partial bundle that had lost its last entries used to be extended without them, so the log signed a checkpoint its bundles didn't match.
