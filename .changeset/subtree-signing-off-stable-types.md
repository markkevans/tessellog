---
"@tessellog/core": minor
"@tessellog/witness": minor
"@tessellog/cli": minor
---

Subtree signing leaves the stable types (ADR 18). `NoteSigner` and `NoteVerifier` no longer have the optional `signSubtree` and `verifySubtree`, and `CosignedSubtree` moves to `@tessellog/core/experimental`; subtree keys come from `parseSubtreeCosignerKey` and `parseSubtreeVerifierKey`. `createWitness` answers only `add-checkpoint`: `createSubtreeSigner` in `@tessellog/witness/experimental` serves `sign-subtree`, and `createSubtreeSigningClient` replaces `WitnessClient.signSubtree`. `tessellog witness` still signs subtrees with an ML-DSA-44 key.
