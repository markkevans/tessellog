---
"@tessellog/core": patch
"@tessellog/audit-trail": patch
---

`verifyInclusion` and `verifyConsistency` refuse negative indices and sizes, and proof hashes that aren't 32 bytes. `auditEvidence` reports a gap in a session's numbering as a range ("missing events 5 to 9") found by sorting, instead of counting through every number up to the highest: forged evidence with an event numbered in the billions used to run the auditor out of memory.
