---
"@tessellog/core": minor
"@tessellog/client": patch
"@tessellog/appender": patch
"@tessellog/witness": patch
"@tessellog/cli": patch
"@tessellog/audit-trail": patch
---

Errors thrown or rejected with something other than an `Error`, such as a custom `fetch` rejecting with a string, are now reported by what they were rather than as "undefined"; core exports `messageOf`. `openSealedEvent` and `auditEvidence` try every key given for an actor, so evidence signed after a key rotation verifies when the auditor holds both keys.
