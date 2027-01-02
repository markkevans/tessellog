# @tessellog/driver-posix

## 0.14.0

### Minor Changes

- 1997bf6: Experimental features, which follow standards that are still drafts, are now imported from `/experimental` paths (ADR 18): offline proofs and subtree proofs and keys from `@tessellog/core/experimental`, mirrors from `@tessellog/witness/experimental`, `@tessellog/driver-posix/experimental` and `@tessellog/driver-conformance/experimental`, audit evidence from `@tessellog/audit-trail/experimental`, and the release library from `@tessellog/cli/experimental`. `AuditEvent` is no longer exported. The API reference now documents audit-trail's `/node` and `/strands` as well. See UPGRADING.md for each name.
- 45a771b: The POSIX log, antispam, witness and mirror stores record their format (ADR 19). Opening a store writes `tessellog <kind> format 1` to `.state/format`, or to `format` for the other stores, the first time, and refuses a store marked with a format newer than this release reads, or with a marker it can't read.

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

- 11648a2: The POSIX driver removes its temporary files when a write fails, instead of leaving `<file>.tmp-<id>` behind after every storage error: when writing or syncing the temporary file fails, when renaming it into place fails, and, for a sequenced batch, the other half of the pair too. A failed integration now waits for its other tile and bundle writes to finish before it reports the failure and releases the lock, rather than leaving them running.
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

### Patch Changes

- b1806d2: Two programs that start at once can no longer both take over a lock left by a crashed writer: a takeover now claims `.state/lock.takeover-<pid>` first and removes the old lock only if it still names the crashed process. A process also recognises its own lock when it opens the same directory by another path, such as a symbolic link, instead of taking it over. This applies to the log driver and to the POSIX witness and mirror stores.
- 6b06815: The POSIX witness and mirror stores refuse every write once closed (`the POSIX witness store is closed`, `the POSIX mirror store is closed`), as the POSIX driver already did. A request still running when a store closed could otherwise write without the lock, racing a new store opened on the same folder.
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

- 1461ac2: The POSIX and object-store drivers frame and check sequenced batches with one shared pair of functions, `encodeBatchPayload` and `decodeBatchPayload`, exported from `@tessellog/appender`. Stored batches are unchanged on disk and in object storage. **Breaking:** `@tessellog/driver-object-store` no longer exports `encodeEntries` and `decodeEntries`; use the appender's functions. `readStoredBatch` now refuses a recorded hash that isn't hex with its own message.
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

- 1b8196b: Every sequenced batch must record its payload's hash. Batches reserved by versions before the hash was added are refused as corrupt instead of being checked on their count alone: a DynamoDB reservation without `hash`, and a POSIX batch file without its header. The D1 coordinator no longer adds a `hash` column to an older `tessellog_batches` table, and the column is `NOT NULL` in new databases. Integrate or discard pending batches before upgrading a log written by such a version.
- a0446a4: Sequenced batches carry their entry count and a SHA-256 of their entries, checked when the log opens, and a batch with no entries is corrupt. The next index is recorded in `.state/next` and is never below the tree size, so a deleted or emptied batch file can no longer make the log hand out an index twice. Batches written by older versions are still read. Hidden files such as `.DS_Store` in `.state/sequenced` are ignored, and other unexpected files stop the driver opening instead of being misread. `sequence([])` no longer writes a file. On the POSIX benchmark the extra write costs about 8% of throughput.

### Patch Changes

- 46dab30: A driver that loses a compare-and-swap now rejects with `TreeStateChangedError` (the tree moved on from `fromSize`) or `CheckpointChangedError` (the stored checkpoint isn't `replaces`), both exported from `@tessellog/appender`. The messages are unchanged. The conformance suite checks the error's name as well as its message, so a third-party driver must throw these classes.
- 0544a11: Garbage collection deletes partial entry bundles at the driver's own `entriesPath`, so static-CT data tiles (`tile/data/…`) are collected too. `partialPathsOf`, `partialPrefixesOf` and `partialBundlesPrefix` take an optional entries path. A damaged `.state/gc`, or one ahead of the size being collected, no longer fails with a bare `SyntaxError` or `RangeError`: integrated sequencing state is still cleared, then collection reports the problem and how to fix it. The POSIX antispam store ignores hidden files such as `.DS_Store` in its segments folder and refuses any other file it doesn't recognise.
- bdf5dbf: A writer restarted in a container usually has the same process ID and host name as the one that crashed, so it found its own process ID in the lock, decided the holder was alive, and refused to start. A lock naming this process is now treated as stale unless this process actually holds it. A second driver opened in the same process is still refused.
- 19a2bdb: Entry bundles and sequenced batches are decoded without recursion, so a batch of very many entries no longer overflows the stack and leaves a log unable to restart. Core exports `splitLengthPrefixed`, the one decoder they now share.
- 17b5da7: The POSIX driver reports a new tree size only once `.state/tree` is on disk. Before, it reported the size while the file was still being written, and kept reporting it if the write failed, so the appender could sign a checkpoint for a tree a restart wouldn't find, and the log then refused to start ("the tree … is behind the published checkpoint").
- 83c4cec: `add` resolves sooner on the POSIX driver: a batch and the next-index mark are now written and flushed side by side, and the mark is only made visible once the batch is safely on disk. On the benchmark machine a quiet log's `add` went from 21 ms to 16 ms.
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

### Patch Changes

- 53cd47c: Each package's npm page now links to the documentation site, and its README links to the guides and its API reference.
- 62c2488: Depend on `@noble/curves` and `@noble/hashes` 2.x.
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
