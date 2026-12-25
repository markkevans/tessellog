---
"@tessellog/appender": minor
---

A new, empty log publishes its empty checkpoint before it integrates anything. After that, an appender that finds entries but no stored checkpoint refuses to sign ("no checkpoint is stored, but the tree already holds N entries"), because a deleted checkpoint looks the same and signing would let whoever deleted it choose the history. After a migration, start the appender once with the new `firstPublication: true` option.
