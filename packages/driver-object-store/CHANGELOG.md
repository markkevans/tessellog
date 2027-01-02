# @tessellog/driver-object-store

## 0.14.0

### Minor Changes

- af5269f: The AWS and Cloudflare drivers and their antispam stores record their format (ADR 19). A log keeps `tessellog log format 1` at `.state/format` in its bucket, checked after the lease is taken and released again if the check fails. The DynamoDB antispam store keeps its marker in the item `format#antispam`, and the D1 one in a `tessellog_format` table. `createDynamoAntispamStore` now returns a promise.
- 496c88a: Helpers that tessellog's packages share with each other have moved out of the main entry points into `@tessellog/core/internal` and `@tessellog/appender/internal`, which make no promise between releases (ADR 18). `partialBundlesPrefix`, `partialTilesPrefix` and `sameKey` are removed. The object-store contracts, `LeaseLostError` and `createMemoryCoordinator` are exported only from `@tessellog/driver-object-store`, and `BundleAddress` only from `@tessellog/core`. audit-trail's sealing steps and the CLI's `runCli` are no longer exported. See UPGRADING.md for each name.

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

## 0.13.2

### Patch Changes

- @tessellog/appender@0.13.2
  - @tessellog/core@0.13.2

## 0.13.1

### Patch Changes

- @tessellog/appender@0.13.1
  - @tessellog/core@0.13.1

## 0.13.0

### Minor Changes

- e69090d: `@tessellog/driver-object-store` exports `DEFAULT_LEASE_DURATION_MS` (60 seconds), the lease the AWS and Cloudflare drivers take when given no `leaseDuration`. `checkLogInvariants` reads each tile once per check, however many entries and checkpoints need it, so it no longer fans out one read per proof step against a remote store.
- 357916e: `ObjectStore` has a new method, `list(prefix)`, which returns every key under a prefix in order, across as many pages as the store needs. The S3, R2 and memory object stores implement it, `R2BucketLike` gains `list`, and `describeObjectStore` checks it. The audit trail's object evidence store uses it: `read` and `forget` used to stop at the first missing sequence number, so a gap in a session's numbering, or a `forget` that stopped part-way, hid every later event and left its record and salt behind. The evidence bucket now needs list permission (`s3:ListBucket` on S3).

### Patch Changes

- 7d2357c: The in-memory driver and the in-memory coordinator now share one sequencer, `createMemoryCoordinator`, which moved to `@tessellog/appender` (`@tessellog/driver-object-store` still exports it). A read from below the collected size throws a `RangeError`. It used to return the retained entries labelled with the requested index.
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
  - @tessellog/appender@0.13.0
  - @tessellog/core@0.13.0

## 0.12.0

### Minor Changes

- 1461ac2: The POSIX and object-store drivers frame and check sequenced batches with one shared pair of functions, `encodeBatchPayload` and `decodeBatchPayload`, exported from `@tessellog/appender`. Stored batches are unchanged on disk and in object storage. **Breaking:** `@tessellog/driver-object-store` no longer exports `encodeEntries` and `decodeEntries`; use the appender's functions. `readStoredBatch` now refuses a recorded hash that isn't hex with its own message.

### Patch Changes

- Updated dependencies [96173b4]
- Updated dependencies [1461ac2]
- Updated dependencies [b8aae22]
- Updated dependencies [598f087]
- Updated dependencies [e885c33]
- Updated dependencies [b648be5]
  - @tessellog/core@0.12.0
  - @tessellog/appender@0.12.0

## 0.11.0

### Minor Changes

- 1b8196b: Every sequenced batch must record its payload's hash. Batches reserved by versions before the hash was added are refused as corrupt instead of being checked on their count alone: a DynamoDB reservation without `hash`, and a POSIX batch file without its header. The D1 coordinator no longer adds a `hash` column to an older `tessellog_batches` table, and the column is `NOT NULL` in new databases. Integrate or discard pending batches before upgrading a log written by such a version.
- 65d8847: Each sequenced batch's reservation in DynamoDB or D1 now records a SHA-256 of its payload, and reading a batch checks the payload's entry count and hash against the reservation. Before, someone who could write the bucket's `.state/` could replace entries that were already acknowledged, or add extra entries that moved later ones onto other indices, and the appender signed the result. A mismatch is now refused as "corrupt sequenced batch …: its entries don't match what was sequenced". Batches reserved by older versions have no hash and are checked on their count. Opening a D1 coordinator adds the new `hash` column to an existing `tessellog_batches` table. `@tessellog/driver-object-store` exports `decodeSequencedBatch` and `payloadHash` for other coordinators, and `describePayloadCoordinator` checks empty, substituted and extended payloads.
- 0e199be: The cloud lease now covers the life of the writer. **Breaking:** `createLeasedDriver` takes `leaseDuration` (with optional `clock` and `onError`) and renews the lease every third of it. Before, the lease was renewed only by integration, so a quiet log lost it after 60 seconds while still publishing, and a second writer could open the log beside it. A `Lease` reports another owner by throwing the new `LeaseLostError`; then `sequence`, `writeIntegration`, `writeCheckpoint` and `collectGarbage` reject with "lost the single-writer lease", so restart the writer. Other renewal failures go to `onError` and are retried, and writes stop only if no renewal succeeds for a whole lease duration. The AWS and Cloudflare drivers take an optional `onError`. `close()` stops the timer.
- cf71bf0: The appender exports `LeaseLostError`, which a `Lease` throws from `renew` when another writer holds the lease. The DynamoDB and D1 leases now throw it. A leased driver treats only that as a lost lease; other renewal failures, such as a throttled request, go to `onError` and are retried until a whole lease duration passes without a successful renewal.
- 7a40500: `storeBatchPayload` and `readStoredBatch` replace `decodeSequencedBatch` and `payloadHash`: they name, store, read and check a sequenced batch's payload in one place, and the DynamoDB and D1 coordinators both use them.
- f675bf4: The object-store, AWS and Cloudflare drivers take `keepPartialTiles: true`, which stops garbage collection deleting partial tiles while it still clears integrated entries from `.state/`. Use it under an R2 bucket lock on `tile/`. The operations guide explains how to lock a log's stored files with S3 Object Lock or R2 bucket locks. The AWS driver's conformance suite now also runs on a bucket with Object Lock in compliance mode.
- 1019dba: **Breaking for custom object stores:** `ObjectStore` gains `create(key, data)`, which writes only if nothing is stored under the key and returns whether it did (`If-None-Match: *` on S3, `onlyIf: { etagDoesNotMatch: "*" }` on R2). The object-store driver now writes tiles and entry bundles with it. An object that is already there with the same content, as after a crash, is accepted. Different content is refused with "refusing to replace …, which already holds different content", as the POSIX driver does. If the store refuses the write itself, as an R2 bucket lock does, the driver accepts the object when it already holds the same content. `describeObjectStore` checks `create`.

### Patch Changes

- 46dab30: A driver that loses a compare-and-swap now rejects with `TreeStateChangedError` (the tree moved on from `fromSize`) or `CheckpointChangedError` (the stored checkpoint isn't `replaces`), both exported from `@tessellog/appender`. The messages are unchanged. The conformance suite checks the error's name as well as its message, so a third-party driver must throw these classes.
- 0544a11: Garbage collection deletes partial entry bundles at the driver's own `entriesPath`, so static-CT data tiles (`tile/data/…`) are collected too. `partialPathsOf`, `partialPrefixesOf` and `partialBundlesPrefix` take an optional entries path. A damaged `.state/gc`, or one ahead of the size being collected, no longer fails with a bare `SyntaxError` or `RangeError`: integrated sequencing state is still cleared, then collection reports the problem and how to fix it. The POSIX antispam store ignores hidden files such as `.DS_Store` in its segments folder and refuses any other file it doesn't recognise.
- 19a2bdb: Entry bundles and sequenced batches are decoded without recursion, so a batch of very many entries no longer overflows the stack and leaves a log unable to restart. Core exports `splitLengthPrefixed`, the one decoder they now share.
- ca5646b: The POSIX and object-store drivers record garbage collection in one format, a decimal size and a newline (`3\n`), written by `formatCollectedSize` and read by `parseCollectedSize`, both exported from `@tessellog/appender`. The object-store driver used to write the size without a newline; a marker in that form is now reported as corrupt, so delete it to collect partial tiles from the start.
- b1873bf: An `add` still waiting on the antispam store when `shutdown()` began could be sequenced and acknowledged after shutdown returned and the lock was released, so the next writer acknowledged another entry at the same index. The appender now checks again just before an entry is batched, and the POSIX and leased drivers refuse writes after `close()`.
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

## 0.10.0

### Minor Changes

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

## 0.9.0

### Patch Changes

- @tessellog/appender@0.9.0
  - @tessellog/core@0.9.0

## 0.8.0

### Patch Changes

- @tessellog/appender@0.8.0
  - @tessellog/core@0.8.0

## 0.7.0

### Patch Changes

- @tessellog/appender@0.7.0
  - @tessellog/core@0.7.0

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

## 0.5.0

### Patch Changes

- Updated dependencies [98e0e4d]
  - @tessellog/core@0.5.0
  - @tessellog/appender@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [b4266cc]
  - @tessellog/core@0.4.0
  - @tessellog/appender@0.4.0

## 0.3.0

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
  - @tessellog/appender@0.3.0
  - @tessellog/core@0.3.0

## 0.2.0

### Patch Changes

- Updated dependencies [1e70018]
  - @tessellog/core@0.2.0
  - @tessellog/appender@0.2.0

## 0.1.2

### Patch Changes

- Updated dependencies [891d113]
  - @tessellog/appender@0.1.2
  - @tessellog/core@0.1.2

## 0.1.1

### Patch Changes

- d664216: Export types that appear in public signatures, so they can be named: `BundleReader` from `@tessellog/appender`, `EntriesPath` from `@tessellog/driver-object-store` and `CtEntryCommon` from `@tessellog/static-ct`.
- Updated dependencies [d664216]
  - @tessellog/appender@0.1.1
  - @tessellog/core@0.1.1

## 0.1.0

### Minor Changes

- 3d9ecf7: First release of tessellog, a TypeScript port of Tessera: tile-based transparency logs (C2SP tlog-tiles, tlog-checkpoint, signed-note), with witnessing, antispam, migration, static CT, and POSIX, AWS and Cloudflare drivers.

### Patch Changes

- Updated dependencies [3d9ecf7]
  - @tessellog/core@0.1.0
  - @tessellog/appender@0.1.0
