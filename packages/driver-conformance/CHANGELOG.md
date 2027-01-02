# @tessellog/driver-conformance

## 0.14.0

### Minor Changes

- 1997bf6: Experimental features, which follow standards that are still drafts, are now imported from `/experimental` paths (ADR 18): offline proofs and subtree proofs and keys from `@tessellog/core/experimental`, mirrors from `@tessellog/witness/experimental`, `@tessellog/driver-posix/experimental` and `@tessellog/driver-conformance/experimental`, audit evidence from `@tessellog/audit-trail/experimental`, and the release library from `@tessellog/cli/experimental`. `AuditEvent` is no longer exported. The API reference now documents audit-trail's `/node` and `/strands` as well. See UPGRADING.md for each name.

### Patch Changes

- Updated dependencies [695138c]
- Updated dependencies [9500534]
- Updated dependencies [3ee144c]
- Updated dependencies [1997bf6]
- Updated dependencies [496c88a]
- Updated dependencies [0c8ce5f]
- Updated dependencies [45a771b]
- Updated dependencies [a4a09eb]
  - @tessellog/core@0.14.0
  - @tessellog/appender@0.14.0
  - @tessellog/witness@0.14.0

## 0.13.2

### Patch Changes

- Updated dependencies [227fd79]
  - @tessellog/witness@0.13.2
  - @tessellog/appender@0.13.2
  - @tessellog/core@0.13.2

## 0.13.1

### Patch Changes

- Updated dependencies [ebedf96]
  - @tessellog/witness@0.13.1
  - @tessellog/appender@0.13.1
  - @tessellog/core@0.13.1

## 0.13.0

### Minor Changes

- 357916e: `ObjectStore` has a new method, `list(prefix)`, which returns every key under a prefix in order, across as many pages as the store needs. The S3, R2 and memory object stores implement it, `R2BucketLike` gains `list`, and `describeObjectStore` checks it. The audit trail's object evidence store uses it: `read` and `forget` used to stop at the first missing sequence number, so a gap in a session's numbering, or a `forget` that stopped part-way, hid every later event and left its record and salt behind. The evidence bucket now needs list permission (`s3:ListBucket` on S3).

### Patch Changes

- 0d9bd23: `batching.maxSize` and `batching.maxAge` are now `batching.writeAtSize` and `batching.writeAtAge`. Neither was a maximum: they say when the appender starts storing a batch, and entries that arrive during a write join the next batch, which `pushback.maxOutstanding` bounds. The old names are refused rather than ignored.
- e69090d: `@tessellog/driver-object-store` exports `DEFAULT_LEASE_DURATION_MS` (60 seconds), the lease the AWS and Cloudflare drivers take when given no `leaseDuration`. `checkLogInvariants` reads each tile once per check, however many entries and checkpoints need it, so it no longer fans out one read per proof step against a remote store.
- d6b45e2: The in-memory coordinator ignores a request to forget entries before a smaller size than it already has, as the DynamoDB and D1 coordinators do. It used to move its retained index back, so later entries were read and numbered from the wrong place. The conformance suites check this, and that every log driver refuses to collect garbage up to a smaller size.
- 7d2357c: The in-memory driver and the in-memory coordinator now share one sequencer, `createMemoryCoordinator`, which moved to `@tessellog/appender` (`@tessellog/driver-object-store` still exports it). A read from below the collected size throws a `RangeError`. It used to return the retained entries labelled with the requested index.
- 0c00692: `verifyGrowth` and `verifyGrowthFromTiles` (core) check that one tree head grew from another, including that an empty tree has the empty root. The client, the appender, the witness and `checkLogInvariants` all use them. The client, the appender and `checkLogInvariants` used to accept an empty checkpoint with any root.
- Updated dependencies [0d9bd23]
- Updated dependencies [1016d27]
- Updated dependencies [f0749e4]
- Updated dependencies [6d0f4c2]
- Updated dependencies [4524a57]
- Updated dependencies [0f24c6a]
- Updated dependencies [061cb7b]
- Updated dependencies [5e7106f]
- Updated dependencies [238769f]
- Updated dependencies [02e625e]
- Updated dependencies [d6b45e2]
- Updated dependencies [7d2357c]
- Updated dependencies [357916e]
- Updated dependencies [0c00692]
- Updated dependencies [8842a34]
- Updated dependencies [0d6de06]
  - @tessellog/appender@0.13.0
  - @tessellog/core@0.13.0
  - @tessellog/witness@0.13.0

## 0.12.0

### Minor Changes

- 598f087: `createMirror` (experimental) runs a C2SP tlog-mirror. It takes a log's checkpoints through `add-checkpoint` without cosigning them, takes the entries through `add-entries` in 256-aligned packages, checking each package's subtree consistency proof before storing it, and cosigns a checkpoint only once its stored tiles reproduce the checkpoint's root. It answers 202 after a partial upload and 409 with where to resume, with a ticket that lets a client finish an upload after the pending checkpoint moves on, accepts gzip-compressed uploads, never moves its checkpoint back, and serves its copy of each log through tlog-tiles under the SHA-256 of the origin. `createMirrorClient` pushes a log to a mirror, resuming from its 409 and 202 replies, and the appender's `mirroring` option pushes every published checkpoint and its entries to a list of mirrors. `tessellog mirror` runs a mirror, and `tessellog serve --mirror "KEY URL"` pushes to one. `createMemoryMirrorStore` holds a mirror in memory, `openPosixMirrorStore` (driver-posix) keeps it in a directory laid out as the mirror serves it, and `describeMirrorStore` (driver-conformance) checks any `MirrorStore`. In core, `parseTilePath` reads a canonical tile or entry bundle path.

### Patch Changes

- Updated dependencies [96173b4]
- Updated dependencies [1461ac2]
- Updated dependencies [b8aae22]
- Updated dependencies [598f087]
- Updated dependencies [e885c33]
- Updated dependencies [b648be5]
  - @tessellog/core@0.12.0
  - @tessellog/appender@0.12.0
  - @tessellog/witness@0.12.0

## 0.11.0

### Minor Changes

- 65d8847: Each sequenced batch's reservation in DynamoDB or D1 now records a SHA-256 of its payload, and reading a batch checks the payload's entry count and hash against the reservation. Before, someone who could write the bucket's `.state/` could replace entries that were already acknowledged, or add extra entries that moved later ones onto other indices, and the appender signed the result. A mismatch is now refused as "corrupt sequenced batch …: its entries don't match what was sequenced". Batches reserved by older versions have no hash and are checked on their count. Opening a D1 coordinator adds the new `hash` column to an existing `tessellog_batches` table. `@tessellog/driver-object-store` exports `decodeSequencedBatch` and `payloadHash` for other coordinators, and `describePayloadCoordinator` checks empty, substituted and extended payloads.
- 46dab30: A driver that loses a compare-and-swap now rejects with `TreeStateChangedError` (the tree moved on from `fromSize`) or `CheckpointChangedError` (the stored checkpoint isn't `replaces`), both exported from `@tessellog/appender`. The messages are unchanged. The conformance suite checks the error's name as well as its message, so a third-party driver must throw these classes.
- f7b10d7: `faultyDriver` takes two new fault kinds, `land-then-fail` and `land-then-crash`, which let the chosen call reach the real driver and then report a failure, as storage that times out after writing does.
- 1019dba: **Breaking for custom object stores:** `ObjectStore` gains `create(key, data)`, which writes only if nothing is stored under the key and returns whether it did (`If-None-Match: *` on S3, `onlyIf: { etagDoesNotMatch: "*" }` on R2). The object-store driver now writes tiles and entry bundles with it. An object that is already there with the same content, as after a crash, is accepted. Different content is refused with "refusing to replace …, which already holds different content", as the POSIX driver does. If the store refuses the write itself, as an R2 bucket lock does, the driver accepts the object when it already holds the same content. `describeObjectStore` checks `create`.

### Patch Changes

- 10ac0a9: The conformance suites check more: later sequenced entries survive repeated garbage collection, a restarted driver resumes collecting from where it stopped, a renewed lease lasts its full duration, and refusals must be real `Error`s rather than any rejection. A driver that passed before may now fail if it rejects with something other than an `Error` or renews its lease incorrectly.
- Updated dependencies [ac816e8]
- Updated dependencies [9ee64da]
- Updated dependencies [cb4eee7]
- Updated dependencies [5eb5918]
- Updated dependencies [9c94fe2]
- Updated dependencies [46dab30]
- Updated dependencies [c3a8dcd]
- Updated dependencies [3f97686]
- Updated dependencies [4c559c3]
- Updated dependencies [0544a11]
- Updated dependencies [e281612]
- Updated dependencies [3230477]
- Updated dependencies [cf71bf0]
- Updated dependencies [f8b3bad]
- Updated dependencies [19a2bdb]
- Updated dependencies [b9d4a01]
- Updated dependencies [0544a11]
- Updated dependencies [e6bc556]
- Updated dependencies [41e42df]
- Updated dependencies [d099964]
- Updated dependencies [9590c57]
- Updated dependencies [ca5646b]
- Updated dependencies [b1873bf]
- Updated dependencies [61ae5b4]
- Updated dependencies [3c5cf53]
- Updated dependencies [ffd9f46]
- Updated dependencies [ff5de09]
- Updated dependencies [78d89c7]
- Updated dependencies [1019dba]
  - @tessellog/appender@0.11.0
  - @tessellog/core@0.11.0
  - @tessellog/witness@0.11.0

## 0.10.0

### Minor Changes

- dbba385: Add `faultyDriver`, which makes a chosen driver call fail or "crash", and `checkLogInvariants`, which checks that acknowledged entries verify at their indices, published checkpoints are consistent and the published size never goes down.
- b44c21f: The log now refuses to sign anything it can't verify ([ADR 15](https://github.com/markkevans/tessellog/blob/main/docs/adr/0015-the-write-path-refuses-what-it-cannot-verify.md)).
  
  **Breaking for anyone who wrote their own driver or object store.**
  - `LogDriver.readSequenced(fromIndex)` and `Coordinator.readSequenced(fromIndex)` return `SequencedBatch` values (`{ firstIndex, entries }`) instead of bare entries. Return the stored batches that hold entries at or after `fromIndex`.
  - `IntegrationUpdate` has a new `fromSize`. Advance the tree state only from that size, and refuse otherwise.
  - `LogDriver.writeCheckpoint(checkpoint, replaces)` takes the checkpoint it replaces, and must refuse if storage holds anything else.
  - `ObjectStore` has a new `replace(key, data, expected)`, a conditional write. `sameContent` is exported to compare contents.
  - Run the conformance suites: they cover each of these.
  
  **New refusals.** The appender stops, and reports why through `onError`, when a sequenced batch is missing, when stored tiles don't reproduce the recorded root, when the tree is behind or inconsistent with the published checkpoint, when the stored checkpoint belongs to another log, and when another writer changed the tree or the checkpoint. [Operating a log](https://markkevans.github.io/tessellog/guides/operations#when-things-go-wrong) explains each message.
  
  **Drivers.** POSIX syncs directories so acknowledged writes survive a power cut, writes tiles and bundles create-only, and takes over a lock left by a crashed process on the same computer. DynamoDB sequencing retries a lost race a bounded number of times with backoff (`reserveAttempts`, `reserveBackoffMs`). S3 and R2 checkpoint writes are conditional.
  
  **New.** `rootFromTiles` in `@tessellog/core`.

### Patch Changes

- Updated dependencies [b44c21f]
  - @tessellog/appender@0.10.0
  - @tessellog/core@0.10.0
  - @tessellog/witness@0.10.0

## 0.9.0

### Patch Changes

- @tessellog/appender@0.9.0
  - @tessellog/core@0.9.0
  - @tessellog/witness@0.9.0

## 0.8.0

### Patch Changes

- @tessellog/appender@0.8.0
  - @tessellog/core@0.8.0
  - @tessellog/witness@0.8.0

## 0.7.0

### Patch Changes

- @tessellog/appender@0.7.0
  - @tessellog/core@0.7.0
  - @tessellog/witness@0.7.0

## 0.6.0

### Minor Changes

- 7539255: Node.js 24 is now the minimum (`engines: >=24`). Node.js 22 reaches end of life on 30 April 2027, and CI now tests on Node.js 24 and 26. Browsers and Cloudflare Workers are unaffected.

### Patch Changes

- Updated dependencies [7539255]
- Updated dependencies [0dc5981]
- Updated dependencies [1ae0d90]
- Updated dependencies [0dc5981]
  - @tessellog/core@0.6.0
  - @tessellog/appender@0.6.0
  - @tessellog/witness@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [98e0e4d]
  - @tessellog/core@0.5.0
  - @tessellog/appender@0.5.0
  - @tessellog/witness@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [b4266cc]
  - @tessellog/core@0.4.0
  - @tessellog/appender@0.4.0
  - @tessellog/witness@0.4.0

## 0.3.0

### Minor Changes

- 6fcbf91: New suites for behaviour that each backend used to test on its own: `describeLogDriverRestarts` (reopening continues sequencing; a second writer is refused while one is open; a new writer is accepted after close), `describeExpiringLease` (a new writer takes over an expired lease and the stale writer fails), `describeSharedCoordinator` and `describeSharedAntispamStore` (a second instance over the same storage sees the first's state), and `describePayloadCoordinator` (missing or corrupt sequenced batches are refused). The AntispamStore suite also checks the first recorded identity's index.

### Patch Changes

- 53cd47c: Each package's npm page now links to the documentation site, and its README links to the guides and its API reference.
- 62c2488: Depend on `@noble/curves` and `@noble/hashes` 2.x.
- 5c8e2ce: `ObjectStore`, `Coordinator` and `Lease` are now defined in `@tessellog/appender` and re-exported unchanged by `@tessellog/driver-object-store`. The conformance suites check drivers against these real contracts instead of local copies.
- Updated dependencies [53cd47c]
- Updated dependencies [62c2488]
- Updated dependencies [5c8e2ce]
- Updated dependencies [5c8e2ce]
- Updated dependencies [bf11d57]
- Updated dependencies [6f82284]
- Updated dependencies [fc8c6ec]
- Updated dependencies [6f82284]
- Updated dependencies [6fcbf91]
  - @tessellog/appender@0.3.0
  - @tessellog/core@0.3.0
  - @tessellog/witness@0.3.0

## 0.2.0

### Patch Changes

- Updated dependencies [1e70018]
  - @tessellog/core@0.2.0
  - @tessellog/appender@0.2.0
  - @tessellog/witness@0.2.0

## 0.1.2

### Patch Changes

- 94a38a0: Accept Vitest 4 and 5 as well as Vitest 3, so third-party drivers can run the conformance suites on current Vitest.
- Updated dependencies [891d113]
  - @tessellog/appender@0.1.2
  - @tessellog/core@0.1.2
  - @tessellog/witness@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies [d664216]
  - @tessellog/appender@0.1.1
  - @tessellog/core@0.1.1
  - @tessellog/witness@0.1.1

## 0.1.0

### Minor Changes

- 3d9ecf7: First release of tessellog, a TypeScript port of Tessera: tile-based transparency logs (C2SP tlog-tiles, tlog-checkpoint, signed-note), with witnessing, antispam, migration, static CT, and POSIX, AWS and Cloudflare drivers.

### Patch Changes

- Updated dependencies [3d9ecf7]
  - @tessellog/core@0.1.0
  - @tessellog/appender@0.1.0
  - @tessellog/witness@0.1.0
