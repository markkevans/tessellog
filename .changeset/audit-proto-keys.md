---
"@tessellog/audit-trail": patch
---

`JsonValueSchema`, and so `sealEvent`, refuse content with a key named `__proto__`, which used to be dropped from the sealed record without a word, and content that contains itself. `sealEvent` reports an invalid event as a `RangeError` naming each problem, and opening a record with such a key reports it rather than "record is not canonical JSON".
