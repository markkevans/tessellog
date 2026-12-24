---
"@tessellog/driver-conformance": minor
---

Add `faultyDriver`, which makes a chosen driver call fail or "crash", and `checkLogInvariants`, which checks that acknowledged entries verify at their indices, published checkpoints are consistent and the published size never goes down.
