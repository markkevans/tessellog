# @tessellog/client

## 0.10.0

### Minor Changes

- d466dbe: `LogClient.tlogProofs({ indices })` makes several offline proofs against one checkpoint. `exportSession` uses it, so every event in an evidence file is proven against the same checkpoint, and `auditEvidence` fails evidence whose events were proven against different checkpoints, which an offline auditor can't tell apart from two versions of the log. `ProofMaker` now has `tlogProofs` instead of `tlogProof`.

### Patch Changes

- Updated dependencies [b44c21f]
  - @tessellog/core@0.10.0

## 0.9.0

### Patch Changes

- @tessellog/core@0.9.0

## 0.8.0

### Patch Changes

- @tessellog/core@0.8.0

## 0.7.0

### Patch Changes

- @tessellog/core@0.7.0

## 0.6.0

### Minor Changes

- 6c8c4df: New package: `@tessellog/cli`, the `tessellog` command. It makes keys (`keygen`), runs a log in a folder (`append`, `serve`) or a witness (`witness`), and checks logs (`verify`, `monitor`, and the experimental `proof make` and `proof verify`).
  
  `@tessellog/client` gains `createMonitor`, which watches a log: each `poll()` proves every new entry, hands it to `onEntry`, and only then trusts the new checkpoint. It takes a `trustStore` to carry on after a restart, and treats an out-of-date checkpoint with the same history as stale rather than as an alarm.
- 1ae0d90: `latestCheckpoint()` and `tlogProof()` now return `{ ok: false, error: "cannot read the checkpoint: …" }` when the checkpoint can't be fetched, for example on a server error or a network failure, instead of throwing. Every client method now reports failures as a `Result`.
- 7539255: Node.js 24 is now the minimum (`engines: >=24`). Node.js 22 reaches end of life on 30 April 2027, and CI now tests on Node.js 24 and 26. Browsers and Cloudflare Workers are unaffected.
- 0dc5981: Simpler integration.
  
  - `createLogClient` takes the log's origin from its verifier key when `origin` is left out.
  - `verifyEntry({ entry, index })` checks the latest checkpoint and proves an entry in one call.
  - `trustStore` remembers the last checkpoint a client trusted, and refuses any checkpoint that rewrites its history. `createMemoryCheckpointStore` keeps it in memory, and `createFileCheckpointStore` (from `@tessellog/client/node`) in a file.
  - `signerFromKey` and `verifierFromKey` load keys from configuration, ignoring surrounding whitespace, and throw a `RangeError` for an unusable key.

### Patch Changes

- Updated dependencies [7539255]
- Updated dependencies [0dc5981]
- Updated dependencies [0dc5981]
  - @tessellog/core@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [98e0e4d]
  - @tessellog/core@0.5.0

## 0.4.0

### Minor Changes

- b4266cc: Experimental: offline proofs in the C2SP `tlog-proof` format. `formatTlogProof` and `parseTlogProof` write and read them, and `verifyTlogProof` checks one against a leaf hash, the log's key and an optional witness policy. It returns `verified`, `failed` (something is proven wrong) or `incomplete` (the witness policy is not met). `LogClient.tlogProof({ index, extra? })` makes one from the latest checkpoint. The spec is still a draft, so these APIs may change in a minor release until it is tagged.

### Patch Changes

- Updated dependencies [b4266cc]
  - @tessellog/core@0.4.0

## 0.3.0

### Patch Changes

- 53cd47c: Each package's npm page now links to the documentation site, and its README links to the guides and its API reference.
- 62c2488: Depend on `@noble/curves` and `@noble/hashes` 2.x.
- Updated dependencies [53cd47c]
- Updated dependencies [62c2488]
- Updated dependencies [5c8e2ce]
- Updated dependencies [bf11d57]
- Updated dependencies [6f82284]
- Updated dependencies [fc8c6ec]
  - @tessellog/core@0.3.0

## 0.2.0

### Minor Changes

- 1e70018: `entries()` verifies whole entry bundles at once instead of one proof per entry: about 100× faster on 1,000-entry ranges and 190× on a full 50,000-entry scan. It now also refuses a bundle with missing or extra entries (previously a bundle missing its last entries ended the stream early without an error), and tampering anywhere in a bundle the range touches, even outside the range. `core` adds `rootFromTilesAndLeaves`, and inclusion proofs from tiles copy less.

### Patch Changes

- Updated dependencies [1e70018]
  - @tessellog/core@0.2.0

## 0.1.2

### Patch Changes

- @tessellog/core@0.1.2

## 0.1.1

### Patch Changes

- @tessellog/core@0.1.1

## 0.1.0

### Minor Changes

- 3d9ecf7: First release of tessellog, a TypeScript port of Tessera: tile-based transparency logs (C2SP tlog-tiles, tlog-checkpoint, signed-note), with witnessing, antispam, migration, static CT, and POSIX, AWS and Cloudflare drivers.

### Patch Changes

- Updated dependencies [3d9ecf7]
  - @tessellog/core@0.1.0
