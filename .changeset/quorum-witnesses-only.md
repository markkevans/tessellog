---
"@tessellog/core": patch
"@tessellog/appender": patch
---

The appender submits checkpoints only to the witnesses its policy's quorum refers to, as Tessera's `NewWitnessGroupFromPolicy` does. Before, it also contacted witnesses the policy listed but the quorum never used, including every listed witness under `quorum none`. `@tessellog/core` exports the new `quorumWitnesses(policy)`.
