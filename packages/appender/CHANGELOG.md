# @tessellog/appender

## 0.14.0

### Minor Changes

- 9500534: What a storage driver or antispam store implements has moved to `@tessellog/appender/driver` (ADR 18): `LogDriver`, `TreeState`, `SequencedBatch`, `IntegrationUpdate`, `EntryBundle`, `AntispamStore`, `FollowedEntry`, and the errors a driver throws, `TreeStateChangedError` and `CheckpointChangedError`.
- 496c88a: Helpers that tessellog's packages share with each other have moved out of the main entry points into `@tessellog/core/internal` and `@tessellog/appender/internal`, which make no promise between releases (ADR 18). `partialBundlesPrefix`, `partialTilesPrefix` and `sameKey` are removed. The object-store contracts, `LeaseLostError` and `createMemoryCoordinator` are exported only from `@tessellog/driver-object-store`, and `BundleAddress` only from `@tessellog/core`. audit-trail's sealing steps and the CLI's `runCli` are no longer exported. See UPGRADING.md for each name.
- 0c8ce5f: Mirroring leaves the appender (ADR 18). The appender gains a stable `onPublished(publication)` option, called with each published checkpoint's bytes and size once they are stored, and loses its `mirroring` option. `startMirroring({ mirrors, files, fetch?, onError? })` in `@tessellog/witness/experimental` pushes to tlog-mirrors, fed by `onPublished` and reading from the driver. The appender now refuses options it doesn't know instead of ignoring them. `tessellog serve --mirror` behaves as before.

### Patch Changes

- Updated dependencies [695138c]
- Updated dependencies [3ee144c]
- Updated dependencies [1997bf6]
- Updated dependencies [496c88a]
- Updated dependencies [0c8ce5f]
- Updated dependencies [45a771b]
- Updated dependencies [a4a09eb]
  - @tessellog/core@0.14.0
  - @tessellog/witness@0.14.0

## 0.13.2

### Patch Changes

- Updated dependencies [227fd79]
  - @tessellog/witness@0.13.2
  - @tessellog/core@0.13.2

## 0.13.1

### Patch Changes

- Updated dependencies [ebedf96]
  - @tessellog/witness@0.13.1
  - @tessellog/core@0.13.1

## 0.13.0

### Minor Changes

- 0d9bd23: `batching.maxSize` and `batching.maxAge` are now `batching.writeAtSize` and `batching.writeAtAge`. Neither was a maximum: they say when the appender starts storing a batch, and entries that arrive during a write join the next batch, which `pushback.maxOutstanding` bounds. The old names are refused rather than ignored.
- 1016d27: `status()` reports `healthy`, which is false while there has been a background failure since the last checkpoint was published, so health checks no longer compare timestamps themselves. A background failure that keeps happening is passed to `onError` once, then again only when its message changes, when it returns after a publication, or after `errorRepeatInterval` (a new option, five minutes by default). It used to be reported on every attempt.
- 7d2357c: The in-memory driver and the in-memory coordinator now share one sequencer, `createMemoryCoordinator`, which moved to `@tessellog/appender` (`@tessellog/driver-object-store` still exports it). A read from below the collected size throws a `RangeError`. It used to return the retained entries labelled with the requested index.
- 357916e: `ObjectStore` has a new method, `list(prefix)`, which returns every key under a prefix in order, across as many pages as the store needs. The S3, R2 and memory object stores implement it, `R2BucketLike` gains `list`, and `describeObjectStore` checks it. The audit trail's object evidence store uses it: `read` and `forget` used to stop at the first missing sequence number, so a gap in a session's numbering, or a `forget` that stopped part-way, hid every later event and left its record and salt behind. The evidence bucket now needs list permission (`s3:ListBucket` on S3).

### Patch Changes

- f0749e4: The appender refuses a driver without `collectGarbage` when it starts, rather than reporting an error from every garbage-collection run. `status().unpublishedEntries` is no longer negative when this process has published a checkpoint but never integrated. `awaitPublication` removes its listener from the caller's signal once the wait is over, so a long-lived signal no longer collects one per call. Overlapping sequenced batches are reported as `sequenced batches overlap: index N is stored more than once`, not as missing entries.
- 6d0f4c2: Core exports `bundleWidth(index, size)`, the width of entry bundle `index` in a tree of `size` entries. The appender's follower, migration and mirroring, the client's streaming and core's own tile reading all use it instead of their own copies of the rule. `LeaseLostError` no longer takes a message, since its message never varied.
- d6b45e2: The in-memory coordinator ignores a request to forget entries before a smaller size than it already has, as the DynamoDB and D1 coordinators do. It used to move its retained index back, so later entries were read and numbered from the wrong place. The conformance suites check this, and that every log driver refuses to collect garbage up to a smaller size.
- 0c00692: `verifyGrowth` and `verifyGrowthFromTiles` (core) check that one tree head grew from another, including that an empty tree has the empty root. The client, the appender, the witness and `checkLogInvariants` all use them. The client, the appender and `checkLogInvariants` used to accept an empty checkpoint with any root.
- 8842a34: The appender refuses a stored entry bundle that holds more or fewer entries than its width, when it extends a partial bundle, follows entries for antispam, migrates a log or pushes to a mirror. A partial bundle that had lost its last entries used to be extended without them, so the log signed a checkpoint its bundles didn't match.
- Updated dependencies [6d0f4c2]
- Updated dependencies [4524a57]
- Updated dependencies [0f24c6a]
- Updated dependencies [061cb7b]
- Updated dependencies [5e7106f]
- Updated dependencies [238769f]
- Updated dependencies [02e625e]
- Updated dependencies [0c00692]
- Updated dependencies [0d6de06]
  - @tessellog/core@0.13.0
  - @tessellog/witness@0.13.0

## 0.12.0

### Minor Changes

- 1461ac2: The POSIX and object-store drivers frame and check sequenced batches with one shared pair of functions, `encodeBatchPayload` and `decodeBatchPayload`, exported from `@tessellog/appender`. Stored batches are unchanged on disk and in object storage. **Breaking:** `@tessellog/driver-object-store` no longer exports `encodeEntries` and `decodeEntries`; use the appender's functions. `readStoredBatch` now refuses a recorded hash that isn't hex with its own message.
- 598f087: `createMirror` (experimental) runs a C2SP tlog-mirror. It takes a log's checkpoints through `add-checkpoint` without cosigning them, takes the entries through `add-entries` in 256-aligned packages, checking each package's subtree consistency proof before storing it, and cosigns a checkpoint only once its stored tiles reproduce the checkpoint's root. It answers 202 after a partial upload and 409 with where to resume, with a ticket that lets a client finish an upload after the pending checkpoint moves on, accepts gzip-compressed uploads, never moves its checkpoint back, and serves its copy of each log through tlog-tiles under the SHA-256 of the origin. `createMirrorClient` pushes a log to a mirror, resuming from its 409 and 202 replies, and the appender's `mirroring` option pushes every published checkpoint and its entries to a list of mirrors. `tessellog mirror` runs a mirror, and `tessellog serve --mirror "KEY URL"` pushes to one. `createMemoryMirrorStore` holds a mirror in memory, `openPosixMirrorStore` (driver-posix) keeps it in a directory laid out as the mirror serves it, and `describeMirrorStore` (driver-conformance) checks any `MirrorStore`. In core, `parseTilePath` reads a canonical tile or entry bundle path.

### Patch Changes

- Updated dependencies [96173b4]
- Updated dependencies [b8aae22]
- Updated dependencies [598f087]
- Updated dependencies [e885c33]
- Updated dependencies [b648be5]
  - @tessellog/core@0.12.0
  - @tessellog/witness@0.12.0

## 0.11.0

### Minor Changes

- ac816e8: Batches adapt to load. Only one batch is sequenced at a time, as before, but entries that arrive while it is being stored now all go into the next batch, even beyond `batching.maxSize`, instead of queueing up as further batches of `maxSize`. A quiet log behaves as before. On disk, a busy log with the default settings went from about 8,100 to 18,000 entries a second.
- cb4eee7: `appender.status()` reports the integrated and published sizes, how many entries are waiting to be published, when the last checkpoint was written and the most recent background failure, so a health check can see a stuck log from inside the writer.
- 46dab30: A driver that loses a compare-and-swap now rejects with `TreeStateChangedError` (the tree moved on from `fromSize`) or `CheckpointChangedError` (the stored checkpoint isn't `replaces`), both exported from `@tessellog/appender`. The messages are unchanged. The conformance suite checks the error's name as well as its message, so a third-party driver must throw these classes.
- 4c559c3: A new, empty log publishes its empty checkpoint before it integrates anything. After that, an appender that finds entries but no stored checkpoint refuses to sign ("no checkpoint is stored, but the tree already holds N entries"), because a deleted checkpoint looks the same and signing would let whoever deleted it choose the history. After a migration, start the appender once with the new `firstPublication: true` option.
- cf71bf0: The appender exports `LeaseLostError`, which a `Lease` throws from `renew` when another writer holds the lease. The DynamoDB and D1 leases now throw it. A leased driver treats only that as a lost lease; other renewal failures, such as a throttled request, go to `onError` and are retried until a whole lease duration passes without a successful renewal.
- ffd9f46: The appender trusts the stored checkpoint only if this log's key signed it. Before, it parsed the checkpoint without checking the signature, so someone who could write the storage but didn't have the key could replace it with an unsigned checkpoint for the empty tree, or a forged one, and turn off the check that stops the log signing a different history. **Breaking:** `NoteSigner` gains an optional `verifier`, which the signers made from keys (`parseSignerKey`, `signerFromKey`, `createRFC6962Signer`, `createRFC6962SignerFrom`) and both KMS signers carry. `createAppender` takes `logVerifier`, which defaults to `signer.verifier`; a custom signer without one must pass it, and a verifier for another key is refused. A stored checkpoint that this key didn't sign stops publication with "the stored checkpoint isn't signed by this log's key".
- 1019dba: **Breaking for custom object stores:** `ObjectStore` gains `create(key, data)`, which writes only if nothing is stored under the key and returns whether it did (`If-None-Match: *` on S3, `onlyIf: { etagDoesNotMatch: "*" }` on R2). The object-store driver now writes tiles and entry bundles with it. An object that is already there with the same content, as after a crash, is accepted. Different content is refused with "refusing to replace …, which already holds different content", as the POSIX driver does. If the store refuses the write itself, as an R2 bucket lock does, the driver accepts the object when it already holds the same content. `describeObjectStore` checks `create`.

### Patch Changes

- 9ee64da: A checkpoint write that landed but reported an error, such as a timeout after an S3 put or a failed directory sync after the rename, stopped publication until restart: every later write was refused as "the checkpoint changed while publishing". When a write fails, the publisher now reads the stored checkpoint, and if it holds exactly the checkpoint just written, carries on from it. The original error still goes to `onError`. A stored checkpoint it didn't write still stops publication.
- 5eb5918: Before extending the right-edge partial entry bundle, the integrator checks each stored entry's leaf hash against the level-0 tile it has just verified against the root. Before, an entry altered at rest was copied into the next bundle and eventually into a full bundle that can only be written once, with nothing reported. A mismatch is now refused as "the stored entry bundle … doesn't match its tile".
- 9c94fe2: The publisher checks that the stored tiles reproduce the tree state before every signature. Before, that check ran only before integrating new entries, so with nothing to integrate and a stored checkpoint for the empty tree, or none, a tampered tree state was signed as it stood.
- c3a8dcd: `equalBytes(a, b)` compares two byte arrays, and `fromHex(hex)` decodes lowercase hex into bytes, returning a `Result`. The client, the appender's `sameContent` and core's proof checks use `equalBytes`, and `tessellog proof verify --leaf-hash` uses `fromHex`.
- 0544a11: Garbage collection deletes partial entry bundles at the driver's own `entriesPath`, so static-CT data tiles (`tile/data/…`) are collected too. `partialPathsOf`, `partialPrefixesOf` and `partialBundlesPrefix` take an optional entries path. A damaged `.state/gc`, or one ahead of the size being collected, no longer fails with a bare `SyntaxError` or `RangeError`: integrated sequencing state is still cleared, then collection reports the problem and how to fix it. The POSIX antispam store ignores hidden files such as `.DS_Store` in its segments folder and refuses any other file it doesn't recognise.
- f8b3bad: Migration refuses a source entry bundle that holds fewer entries than its width before copying any of it. It used to copy the short bundle and shift every later entry to the wrong index in the target.
- 41e42df: Pushback now counts only the entries this appender accepted and that aren't yet in the tree. A backlog left by a previous run could previously drive the count below zero and let far more entries in than `pushback.maxOutstanding` allows.
- d099964: Pushback no longer copies its list of acknowledged entries on every `add`. With thousands of entries in flight, that copy took nearly half the CPU time spent appending.
- 9590c57: Errors thrown or rejected with something other than an `Error`, such as a custom `fetch` rejecting with a string, are now reported by what they were rather than as "undefined"; core exports `messageOf`. `openSealedEvent` and `auditEvidence` try every key given for an actor, so evidence signed after a key rotation verifies when the auditor holds both keys.
- ca5646b: The POSIX and object-store drivers record garbage collection in one format, a decimal size and a newline (`3\n`), written by `formatCollectedSize` and read by `parseCollectedSize`, both exported from `@tessellog/appender`. The object-store driver used to write the size without a newline; a marker in that form is now reported as corrupt, so delete it to collect partial tiles from the start.
- b1873bf: An `add` still waiting on the antispam store when `shutdown()` began could be sequenced and acknowledged after shutdown returned and the lock was released, so the next writer acknowledged another entry at the same index. The appender now checks again just before an entry is batched, and the POSIX and leased drivers refuse writes after `close()`.
- 78d89c7: The witness refuses a request body larger than `maxRequestBytes` (1 MiB by default) with 413, without reading it all. The witness client refuses a reply larger than `maxReplyBytes` (256 KiB by default) and takes an abort signal; the appender uses it so a witness that doesn't answer within the timeout has its request cancelled, not just ignored.
- Updated dependencies [c3a8dcd]
- Updated dependencies [3f97686]
- Updated dependencies [0544a11]
- Updated dependencies [e281612]
- Updated dependencies [3230477]
- Updated dependencies [19a2bdb]
- Updated dependencies [b9d4a01]
- Updated dependencies [0544a11]
- Updated dependencies [e6bc556]
- Updated dependencies [9590c57]
- Updated dependencies [61ae5b4]
- Updated dependencies [3c5cf53]
- Updated dependencies [ffd9f46]
- Updated dependencies [ff5de09]
- Updated dependencies [78d89c7]
  - @tessellog/core@0.11.0
  - @tessellog/witness@0.11.0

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
  - @tessellog/core@0.10.0
  - @tessellog/witness@0.10.0

## 0.9.0

### Patch Changes

- @tessellog/core@0.9.0
  - @tessellog/witness@0.9.0

## 0.8.0

### Patch Changes

- @tessellog/core@0.8.0
  - @tessellog/witness@0.8.0

## 0.7.0

### Patch Changes

- @tessellog/core@0.7.0
  - @tessellog/witness@0.7.0

## 0.6.0

### Minor Changes

- 7539255: Node.js 24 is now the minimum (`engines: >=24`). Node.js 22 reaches end of life on 30 April 2027, and CI now tests on Node.js 24 and 26. Browsers and Cloudflare Workers are unaffected.
- 1ae0d90: `POST /add` no longer waits forever when an entry can't be published, for example while the witnesses needed for publication are unreachable. After `publicationTimeout` (default 30 seconds) the handler answers `202 Accepted` with the entry's index and `Retry-After: 10`: the entry has its place in the log but is not yet published. To support this, `appender.awaitPublication(index, { signal })` accepts an `AbortSignal` and stops waiting when it aborts. The handler also answers `413` instead of `500` when the appender refuses an entry as too large for its layout.

### Patch Changes

- Updated dependencies [7539255]
- Updated dependencies [0dc5981]
- Updated dependencies [0dc5981]
  - @tessellog/core@0.6.0
  - @tessellog/witness@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [98e0e4d]
  - @tessellog/core@0.5.0
  - @tessellog/witness@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [b4266cc]
  - @tessellog/core@0.4.0
  - @tessellog/witness@0.4.0

## 0.3.0

### Minor Changes

- 5c8e2ce: The appender submits checkpoints only to the witnesses its policy's quorum refers to. Before, it also contacted witnesses the policy listed but the quorum never used, including every listed witness under `quorum none`. `@tessellog/core` exports the new `quorumWitnesses(policy)`.

### Patch Changes

- 53cd47c: Each package's npm page now links to the documentation site, and its README links to the guides and its API reference.
- 62c2488: Depend on `@noble/curves` and `@noble/hashes` 2.x.
- 5c8e2ce: `ObjectStore`, `Coordinator` and `Lease` are now defined in `@tessellog/appender` and re-exported unchanged by `@tessellog/driver-object-store`. The conformance suites check drivers against these real contracts instead of local copies.
- Updated dependencies [53cd47c]
- Updated dependencies [62c2488]
- Updated dependencies [5c8e2ce]
- Updated dependencies [bf11d57]
- Updated dependencies [6f82284]
- Updated dependencies [fc8c6ec]
- Updated dependencies [6f82284]
- Updated dependencies [6fcbf91]
  - @tessellog/core@0.3.0
  - @tessellog/witness@0.3.0

## 0.2.0

### Patch Changes

- Updated dependencies [1e70018]
  - @tessellog/core@0.2.0
  - @tessellog/witness@0.2.0

## 0.1.2

### Patch Changes

- 891d113: Depend on zod 4.6.7, which fixes GHSA-mrhx-c7xc-m3w5 (high: memory exhaustion while validating oversized constrained collections). Zod 3 has no fixed release. Appender options and their defaults are unchanged.
- @tessellog/core@0.1.2
  - @tessellog/witness@0.1.2

## 0.1.1

### Patch Changes

- d664216: Export types that appear in public signatures, so they can be named: `BundleReader` from `@tessellog/appender`, `EntriesPath` from `@tessellog/driver-object-store` and `CtEntryCommon` from `@tessellog/static-ct`.
- @tessellog/core@0.1.1
  - @tessellog/witness@0.1.1

## 0.1.0

### Minor Changes

- 3d9ecf7: First release of tessellog, a TypeScript port of Tessera: tile-based transparency logs (C2SP tlog-tiles, tlog-checkpoint, signed-note), with witnessing, antispam, migration, static CT, and POSIX, AWS and Cloudflare drivers.

### Patch Changes

- Updated dependencies [3d9ecf7]
  - @tessellog/core@0.1.0
  - @tessellog/witness@0.1.0
