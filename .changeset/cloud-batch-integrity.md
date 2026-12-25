---
"@tessellog/driver-object-store": minor
"@tessellog/driver-aws": minor
"@tessellog/driver-cloudflare": minor
"@tessellog/driver-conformance": minor
---

Each sequenced batch's reservation in DynamoDB or D1 now records a SHA-256 of its payload, and reading a batch checks the payload's entry count and hash against the reservation. Before, someone who could write the bucket's `.state/` could replace entries that were already acknowledged, or add extra entries that moved later ones onto other indices, and the appender signed the result. A mismatch is now refused as "corrupt sequenced batch …: its entries don't match what was sequenced". Batches reserved by older versions have no hash and are checked on their count. Opening a D1 coordinator adds the new `hash` column to an existing `tessellog_batches` table. `@tessellog/driver-object-store` exports `decodeSequencedBatch` and `payloadHash` for other coordinators, and `describePayloadCoordinator` checks empty, substituted and extended payloads.
