---
"@tessellog/driver-object-store": minor
"@tessellog/driver-aws": minor
"@tessellog/driver-cloudflare": minor
---

The AWS and Cloudflare drivers and their antispam stores record their format (ADR 19). A log keeps `tessellog log format 1` at `.state/format` in its bucket, checked after the lease is taken and released again if the check fails. The DynamoDB antispam store keeps its marker in the item `format#antispam`, and the D1 one in a `tessellog_format` table. `createDynamoAntispamStore` now returns a promise.
