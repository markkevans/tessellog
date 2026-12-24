---
"@tessellog/client": minor
"@tessellog/audit-trail": minor
---

`LogClient.tlogProofs({ indices })` makes several offline proofs against one checkpoint. `exportSession` uses it, so every event in an evidence file is proven against the same checkpoint, and `auditEvidence` fails evidence whose events were proven against different checkpoints, which an offline auditor can't tell apart from two versions of the log. `ProofMaker` now has `tlogProofs` instead of `tlogProof`.
