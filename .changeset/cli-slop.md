---
"@tessellog/cli": patch
---

`serve`, `witness` and `mirror` report a background error as `error: <message>`, without the error's class name in front (`error: Error: …` before).
