---
"@tessellog/appender": patch
---

Pushback now counts only the entries this appender accepted and that aren't yet in the tree. A backlog left by a previous run could previously drive the count below zero and let far more entries in than `pushback.maxOutstanding` allows.
