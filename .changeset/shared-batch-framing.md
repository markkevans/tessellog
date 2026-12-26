---
"@tessellog/appender": minor
"@tessellog/driver-object-store": minor
"@tessellog/driver-posix": patch
---

The POSIX and object-store drivers frame and check sequenced batches with one shared pair of functions, `encodeBatchPayload` and `decodeBatchPayload`, exported from `@tessellog/appender`. Stored batches are unchanged on disk and in object storage. **Breaking:** `@tessellog/driver-object-store` no longer exports `encodeEntries` and `decodeEntries`; use the appender's functions. `readStoredBatch` now refuses a recorded hash that isn't hex with its own message.
