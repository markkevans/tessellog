---
"@tessellog/driver-object-store": minor
"@tessellog/driver-aws": minor
"@tessellog/driver-cloudflare": minor
---

The object-store, AWS and Cloudflare drivers take `keepPartialTiles: true`, which stops garbage collection deleting partial tiles while it still clears integrated entries from `.state/`. Use it under an R2 bucket lock on `tile/`. The operations guide explains how to lock a log's stored files with S3 Object Lock or R2 bucket locks. The AWS driver's conformance suite now also runs on a bucket with Object Lock in compliance mode.
