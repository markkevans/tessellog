---
"@tessellog/cli": minor
---

New command: `tessellog audit EVIDENCE --log-key KEY --actor-key KEY`, which checks an audit trail's evidence file offline, as `auditEvidence` does, and exits 0, 1, 2 or 3. Auditors no longer need to write a script.
