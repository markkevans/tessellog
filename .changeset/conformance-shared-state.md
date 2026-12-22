---
"@tessellog/driver-conformance": patch
---

New suites for behaviour that each backend used to test on its own: `describeLogDriverRestarts` (reopening continues sequencing; a second writer is refused while one is open; a new writer is accepted after close), `describeExpiringLease` (a new writer takes over an expired lease and the stale writer fails), `describeSharedCoordinator` and `describeSharedAntispamStore` (a second instance over the same storage sees the first's state), and `describePayloadCoordinator` (missing or corrupt sequenced batches are refused). The AntispamStore suite also checks the first recorded identity's index.
