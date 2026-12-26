---
"@tessellog/witness": minor
"@tessellog/core": minor
---

The witness serves tlog-witness's optional `sign-subtree` endpoint when one of its cosigners has an ML-DSA-44 key, and answers 501 otherwise. It signs a subtree `[start, end)` of a checkpoint it has cosigned, once the subtree consistency proof checks out, answering 400, 403, 404 or 422 as the spec orders. The witness client gains `signSubtree`, which returns the subtree cosignature only once it verifies. In core, `NoteSigner` gains an optional `signSubtree` and `NoteVerifier` an optional `verifySubtree`; ML-DSA-44 keys have both, and an ML-DSA-44 signer now carries its `verifier`. Interop runs both ways against transparency-dev/witness.
