---
"@tessellog/cli": patch
---

`serve`, `witness`, `mirror` and `append` release what they opened when they fail. `serve` on a port already in use used to keep running in the background, holding the log's lock and publishing checkpoints, and `witness` and `mirror` kept their stores locked; `append` with a file too large to add left its appender running, and the files it had already added unpublished.
