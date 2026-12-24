---
"@tessellog/appender": minor
"@tessellog/core": minor
"@tessellog/driver-object-store": minor
"@tessellog/driver-posix": minor
"@tessellog/driver-aws": minor
"@tessellog/driver-cloudflare": minor
"@tessellog/driver-conformance": minor
---

The log now refuses to sign anything it can't verify ([ADR 15](https://github.com/markkevans/tessellog/blob/main/docs/adr/0015-the-write-path-refuses-what-it-cannot-verify.md)).

**Breaking for anyone who wrote their own driver or object store.**
- `LogDriver.readSequenced(fromIndex)` and `Coordinator.readSequenced(fromIndex)` return `SequencedBatch` values (`{ firstIndex, entries }`) instead of bare entries. Return the stored batches that hold entries at or after `fromIndex`.
- `IntegrationUpdate` has a new `fromSize`. Advance the tree state only from that size, and refuse otherwise.
- `LogDriver.writeCheckpoint(checkpoint, replaces)` takes the checkpoint it replaces, and must refuse if storage holds anything else.
- `ObjectStore` has a new `replace(key, data, expected)`, a conditional write. `sameContent` is exported to compare contents.
- Run the conformance suites: they cover each of these.

**New refusals.** The appender stops, and reports why through `onError`, when a sequenced batch is missing, when stored tiles don't reproduce the recorded root, when the tree is behind or inconsistent with the published checkpoint, when the stored checkpoint belongs to another log, and when another writer changed the tree or the checkpoint. [Operating a log](https://markkevans.github.io/tessellog/guides/operations#when-things-go-wrong) explains each message.

**Drivers.** POSIX syncs directories so acknowledged writes survive a power cut, writes tiles and bundles create-only, and takes over a lock left by a crashed process on the same computer. DynamoDB sequencing retries a lost race a bounded number of times with backoff (`reserveAttempts`, `reserveBackoffMs`). S3 and R2 checkpoint writes are conditional.

**New.** `rootFromTiles` in `@tessellog/core`.
