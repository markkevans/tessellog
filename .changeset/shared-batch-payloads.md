---
"@tessellog/driver-object-store": minor
"@tessellog/driver-aws": patch
"@tessellog/driver-cloudflare": patch
---

`storeBatchPayload` and `readStoredBatch` replace `decodeSequencedBatch` and `payloadHash`: they name, store, read and check a sequenced batch's payload in one place, and the DynamoDB and D1 coordinators both use them.
