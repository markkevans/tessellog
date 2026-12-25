---
"@tessellog/appender": patch
---

A checkpoint write that landed but reported an error, such as a timeout after an S3 put or a failed directory sync after the rename, stopped publication until restart: every later write was refused as "the checkpoint changed while publishing". When a write fails, the publisher now reads the stored checkpoint, and if it holds exactly the checkpoint just written, carries on from it. The original error still goes to `onError`. A stored checkpoint it didn't write still stops publication.
