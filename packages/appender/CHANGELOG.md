# @tessellog/appender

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
