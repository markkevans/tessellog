---
"@tessellog/driver-object-store": minor
"@tessellog/driver-aws": minor
"@tessellog/driver-cloudflare": minor
---

The cloud lease now covers the life of the writer. **Breaking:** `createLeasedDriver` takes `leaseDuration` (with optional `clock` and `onError`) and renews the lease every third of it. Before, the lease was renewed only by integration, so a quiet log lost it after 60 seconds while still publishing, and a second writer could open the log beside it. A `Lease` reports another owner by throwing the new `LeaseLostError`; then `sequence`, `writeIntegration`, `writeCheckpoint` and `collectGarbage` reject with "lost the single-writer lease", so restart the writer. Other renewal failures go to `onError` and are retried, and writes stop only if no renewal succeeds for a whole lease duration. The AWS and Cloudflare drivers take an optional `onError`. `close()` stops the timer.
