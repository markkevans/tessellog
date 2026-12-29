---
"@tessellog/client": patch
---

`checkConsistency` now refuses an empty checkpoint whose root is not the empty tree's. It used to accept any root at size 0, so a trust store holding such a checkpoint treated whatever followed as consistent.
