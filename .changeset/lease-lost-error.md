---
"@tessellog/appender": minor
"@tessellog/driver-object-store": minor
"@tessellog/driver-aws": minor
"@tessellog/driver-cloudflare": minor
---

The appender exports `LeaseLostError`, which a `Lease` throws from `renew` when another writer holds the lease. The DynamoDB and D1 leases now throw it. A leased driver treats only that as a lost lease; other renewal failures, such as a throttled request, go to `onError` and are retried until a whole lease duration passes without a successful renewal.
