---
"@tessellog/appender": minor
"@tessellog/driver-conformance": patch
---

Breaking: `batching.maxSize` and `batching.maxAge` are now `batching.writeAtSize` and `batching.writeAtAge`. Neither was a maximum: they say when the appender starts storing a batch, and entries that arrive during a write join the next batch, which `pushback.maxOutstanding` bounds. The old names are refused rather than ignored.
