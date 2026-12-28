---
"@tessellog/core": minor
"@tessellog/client": patch
---

Core exports `witnessPolicyProblem({ signatures, policy, logKey })`, which says why a checkpoint's cosignatures don't satisfy a witness policy, or returns `undefined` when they do. `verifyTlogProof` and the client's checkpoint check both use it, so their messages can't drift apart.
