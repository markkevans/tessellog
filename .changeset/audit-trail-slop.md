---
"@tessellog/audit-trail": minor
---

`EvidenceObjects` now needs `create`, as every `ObjectStore` has, and the object evidence store saves an event with it. Two writers saving the same event at once can no longer both succeed: the second is refused with `session … already has event …`. The file evidence store refuses an event it already holds with that same `RangeError`, instead of the file system's `EEXIST`, so all three stores fail the same way.
