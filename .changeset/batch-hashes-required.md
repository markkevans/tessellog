---
"@tessellog/driver-object-store": minor
"@tessellog/driver-aws": minor
"@tessellog/driver-cloudflare": minor
"@tessellog/driver-posix": minor
---

Every sequenced batch must record its payload's hash. Batches reserved by versions before the hash was added are refused as corrupt instead of being checked on their count alone: a DynamoDB reservation without `hash`, and a POSIX batch file without its header. The D1 coordinator no longer adds a `hash` column to an older `tessellog_batches` table, and the column is `NOT NULL` in new databases. Integrate or discard pending batches before upgrading a log written by such a version.
