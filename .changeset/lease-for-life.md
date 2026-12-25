---
"@tessellog/driver-object-store": minor
"@tessellog/driver-aws": minor
"@tessellog/driver-cloudflare": minor
---

The cloud lease now covers the life of the writer. **Breaking:** `createLeasedDriver` takes `renewInterval` and renews the lease on a timer; the AWS and Cloudflare drivers renew every third of `leaseDuration`. Before, the lease was renewed only by integration, so a quiet log lost it after 60 seconds while still publishing, and a second writer could open the log beside it. If a renewal fails, `sequence`, `writeIntegration`, `writeCheckpoint` and `collectGarbage` reject with "lost the single-writer lease", with the renewal's error as the cause, so restart the writer. `close()` stops the timer.
