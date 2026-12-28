---
"@tessellog/driver-object-store": minor
"@tessellog/driver-conformance": patch
---

`@tessellog/driver-object-store` exports `DEFAULT_LEASE_DURATION_MS` (60 seconds), the lease the AWS and Cloudflare drivers take when given no `leaseDuration`. `checkLogInvariants` reads each tile once per check, however many entries and checkpoints need it, so it no longer fans out one read per proof step against a remote store.
