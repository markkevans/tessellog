---
"@tessellog/appender": patch
---

The publisher checks that the stored tiles reproduce the tree state before every signature. Before, that check ran only before integrating new entries, so with nothing to integrate and a stored checkpoint for the empty tree, or none, a tampered tree state was signed as it stood.
