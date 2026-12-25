---
"@tessellog/appender": minor
---

Batches adapt to load. Only one batch is sequenced at a time, as before, but entries that arrive while it is being stored now all go into the next batch, even beyond `batching.maxSize`, instead of queueing up as further batches of `maxSize`. A quiet log behaves as before. On disk, a busy log with the default settings went from about 8,100 to 18,000 entries a second.
