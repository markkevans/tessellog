---
"@tessellog/audit-trail": minor
---

Recording survives failures. A failed `add` no longer leaves a permanent gap: the next event reuses the number. Each event is saved as pending before its commitment goes to the log, and `resumeSession` finishes an event that was interrupted part-way through, so a crash can't leave a commitment in the log with no record to open it.

**Breaking for custom evidence stores:** `EvidenceStore` has three new methods, `savePending`, `readPending` and `clearPending`, and `forget` must also forget the pending event. The memory, file and object stores implement them.
