# Changelog

Every tessellog package shares one version number. This file lists each release's changes once, with the packages they touched. Each package's own `CHANGELOG.md` lists only the changes to that package.

## 0.10.0

### Minor changes

- The log now refuses to sign anything it can't verify ([ADR 15](https://github.com/markkevans/tessellog/blob/main/docs/adr/0015-the-write-path-refuses-what-it-cannot-verify.md)).

  **Breaking for anyone who wrote their own driver or object store.**
  - `LogDriver.readSequenced(fromIndex)` and `Coordinator.readSequenced(fromIndex)` return `SequencedBatch` values (`{ firstIndex, entries }`) instead of bare entries. Return the stored batches that hold entries at or after `fromIndex`.
  - `IntegrationUpdate` has a new `fromSize`. Advance the tree state only from that size, and refuse otherwise.
  - `LogDriver.writeCheckpoint(checkpoint, replaces)` takes the checkpoint it replaces, and must refuse if storage holds anything else.
  - `ObjectStore` has a new `replace(key, data, expected)`, a conditional write. `sameContent` is exported to compare contents.
  - Run the conformance suites: they cover each of these.

  **New refusals.** The appender stops, and reports why through `onError`, when a sequenced batch is missing, when stored tiles don't reproduce the recorded root, when the tree is behind or inconsistent with the published checkpoint, when the stored checkpoint belongs to another log, and when another writer changed the tree or the checkpoint. [Operating a log](https://markkevans.github.io/tessellog/guides/operations#when-things-go-wrong) explains each message.

  **Drivers.** POSIX syncs directories so acknowledged writes survive a power cut, writes tiles and bundles create-only, and takes over a lock left by a crashed process on the same computer. DynamoDB sequencing retries a lost race a bounded number of times with backoff (`reserveAttempts`, `reserveBackoffMs`). S3 and R2 checkpoint writes are conditional.

  **New.** `rootFromTiles` in `@tessellog/core`.

  Packages: `@tessellog/appender`, `@tessellog/core`, `@tessellog/driver-aws`, `@tessellog/driver-cloudflare`, `@tessellog/driver-conformance`, `@tessellog/driver-object-store`, `@tessellog/driver-posix`.

- Recording survives failures. A failed `add` no longer leaves a permanent gap: the next event reuses the number. Each event is saved as pending before its commitment goes to the log, and `resumeSession` finishes an event that was interrupted part-way through, so a crash can't leave a commitment in the log with no record to open it.

  **Breaking for custom evidence stores:** `EvidenceStore` has three new methods, `savePending`, `readPending` and `clearPending`, and `forget` must also forget the pending event. The memory, file and object stores implement them.

  Packages: `@tessellog/audit-trail`.

- `LogClient.tlogProofs({ indices })` makes several offline proofs against one checkpoint. `exportSession` uses it, so every event in an evidence file is proven against the same checkpoint, and `auditEvidence` fails evidence whose events were proven against different checkpoints, which an offline auditor can't tell apart from two versions of the log. `ProofMaker` now has `tlogProofs` instead of `tlogProof`.

  Packages: `@tessellog/audit-trail`, `@tessellog/client`.

- Add `tessellog release publish|verify|watch` (experimental, as it relies on offline proofs): publish a signed manifest of a release's files to a witnessed log, check a download before installing it with no network, and get alerted to releases signed with your key that you didn't publish. The release-transparency tutorial now runs entirely with `npx tessellog`. The functions behind it (`publishRelease`, `verifyDownload`, `createReleaseWatcher`, `formatManifest` and `parseManifest`) are exported from `@tessellog/cli` for your own tooling. Manifests use the format `tessellog/release/v1`.

  Packages: `@tessellog/cli`.

- Add `faultyDriver`, which makes a chosen driver call fail or "crash", and `checkLogInvariants`, which checks that acknowledged entries verify at their indices, published checkpoints are consistent and the published size never goes down.

  Packages: `@tessellog/driver-conformance`.

## 0.9.0

### Minor changes

- New command: `tessellog audit EVIDENCE --log-key KEY --actor-key KEY`, which checks an audit trail's evidence file offline, as `auditEvidence` does, and exits 0, 1, 2 or 3. Auditors no longer need to write a script.

  Packages: `@tessellog/cli`.

### Patch changes

- More tests, found by mutation testing, and a documented limit: an audit can't tell that events were left off the end of a session, so close each session with a final event.

  Packages: `@tessellog/audit-trail`, `@tessellog/cli`.

## 0.8.0

### Minor changes

- `createObjectEvidenceStore({ objects, prefix })` keeps evidence in object storage, such as S3 (`createS3ObjectStore`) or R2 (`createR2ObjectStore`), one object per event. `resumeSession(id)` carries on a session after a restart, numbering new events after the last one stored, so a long-running service keeps one unbroken session.

  Packages: `@tessellog/audit-trail`.

- The log handler lets web pages on any site read the log's public files (`access-control-allow-origin: *` on the checkpoint, tiles and entry bundles), so a page can check records in the visitor's browser. Adding entries is unchanged.

  Packages: `@tessellog/http`.

### Patch changes

- Ctrl-C no longer leaves a log locked. Under `npx`, a terminal's Ctrl-C reaches the command twice, and the second signal stopped `serve` before it released the log's lock, so the next `serve` refused to start. Repeated signals now just wait for the clean shutdown.

  Packages: `@tessellog/cli`.

- `serveNode` now passes the request's headers on to the handler. It used to drop them, so a wrapper that checked an `Authorization` header, as in the guide's "Who may add records", never saw it.

  Packages: `@tessellog/http`.

## 0.7.0

### Minor changes

- New package: `@tessellog/audit-trail`, a tamper-evident audit trail on a log. Records stay in your own store, and the log holds only salted commitments, each signed by the actor who made the event. `exportSession` writes an evidence file with offline proofs, and `auditEvidence` checks it offline: that every event matches its record, was signed by its actor and is in the log, that none is missing or repeated, and that the witness policy is met. The evidence format relies on tlog proofs, so it is experimental. It was the core of the `agent-audit` example.

  Packages: `@tessellog/audit-trail`.

## 0.6.0

### Minor changes

- Node.js 24 is now the minimum (`engines: >=24`). Node.js 22 reaches end of life on 30 April 2027, and CI now tests on Node.js 24 and 26. Browsers and Cloudflare Workers are unaffected.

  Packages: `@tessellog/appender`, `@tessellog/client`, `@tessellog/core`, `@tessellog/driver-aws`, `@tessellog/driver-cloudflare`, `@tessellog/driver-conformance`, `@tessellog/driver-object-store`, `@tessellog/driver-posix`, `@tessellog/http`, `@tessellog/static-ct`, `@tessellog/witness`.

- `POST /add` no longer waits forever when an entry can't be published, for example while the witnesses needed for publication are unreachable. After `publicationTimeout` (default 30 seconds) the handler answers `202 Accepted` with the entry's index and `Retry-After: 10`: the entry has its place in the log but is not yet published. To support this, `appender.awaitPublication(index, { signal })` accepts an `AbortSignal` and stops waiting when it aborts. The handler also answers `413` instead of `500` when the appender refuses an entry as too large for its layout.

  Packages: `@tessellog/appender`, `@tessellog/http`.

- New package: `@tessellog/cli`, the `tessellog` command. It makes keys (`keygen`), runs a log in a folder (`append`, `serve`) or a witness (`witness`), and checks logs (`verify`, `monitor`, and the experimental `proof make` and `proof verify`).

  `@tessellog/client` gains `createMonitor`, which watches a log: each `poll()` proves every new entry, hands it to `onEntry`, and only then trusts the new checkpoint. It takes a `trustStore` to carry on after a restart, and treats an out-of-date checkpoint with the same history as stale rather than as an alarm.

  Packages: `@tessellog/cli`, `@tessellog/client`.

- `latestCheckpoint()` and `tlogProof()` now return `{ ok: false, error: "cannot read the checkpoint: …" }` when the checkpoint can't be fetched, for example on a server error or a network failure, instead of throwing. Every client method now reports failures as a `Result`.

  Packages: `@tessellog/client`.

- Simpler integration.

  - `createLogClient` takes the log's origin from its verifier key when `origin` is left out.
  - `verifyEntry({ entry, index })` checks the latest checkpoint and proves an entry in one call.
  - `trustStore` remembers the last checkpoint a client trusted, and refuses any checkpoint that rewrites its history. `createMemoryCheckpointStore` keeps it in memory, and `createFileCheckpointStore` (from `@tessellog/client/node`) in a file.
  - `signerFromKey` and `verifierFromKey` load keys from configuration, ignoring surrounding whitespace, and throw a `RangeError` for an unusable key.

  Packages: `@tessellog/client`, `@tessellog/core`.

### Patch changes

- Errors from `parseSignerKey` and `parseCosignerKey` no longer repeat a malformed private key, so they are safe to log. They now say `malformed signer key`.

  Packages: `@tessellog/core`.

- `createTessellogTable` succeeds when the table already exists, so it is safe to call every time a log starts.

  Packages: `@tessellog/driver-aws`.

## 0.5.0

### Minor changes

- ML-DSA-44 witness cosignatures (C2SP tlog-cosignature v1.1.0, key type `0x06`), which C2SP recommends for new witnesses. `parseCosignerKey` and `parseCosignerVerifierKey` accept ML-DSA-44 keys in Go's format as well as Ed25519, so witnesses, `tlog-policy` files, clients and `verifyTlogProof` support post-quantum witnesses with no other change. `generateCosignerKey({ name, algorithm: "ml-dsa-44" | "ed25519" })` makes a witness key pair. A cosigner key of an unknown type is now refused with "is not an Ed25519 (0x04) or ML-DSA-44 (0x06) cosignature key". `@tessellog/core` now depends on `@noble/post-quantum`.

  Packages: `@tessellog/core`.

## 0.4.0

### Minor changes

- Experimental: offline proofs in the C2SP `tlog-proof` format. `formatTlogProof` and `parseTlogProof` write and read them, and `verifyTlogProof` checks one against a leaf hash, the log's key and an optional witness policy. It returns `verified`, `failed` (something is proven wrong) or `incomplete` (the witness policy is not met). `LogClient.tlogProof({ index, extra? })` makes one from the latest checkpoint. The spec is still a draft, so these APIs may change in a minor release until it is tagged.

  Packages: `@tessellog/client`, `@tessellog/core`.

## 0.3.0

### Minor changes

- The appender submits checkpoints only to the witnesses its policy's quorum refers to. Before, it also contacted witnesses the policy listed but the quorum never used, including every listed witness under `quorum none`. `@tessellog/core` exports the new `quorumWitnesses(policy)`.

  Packages: `@tessellog/appender`, `@tessellog/core`.

- `parseVerifierKey`, `parseCosignerVerifierKey` and `cosignatureVerifierKeyFrom` refuse an Ed25519 public key of small order or with a non-canonical encoding. Under such a key some signatures verify over any message. Verification already refused those signatures; the key is now refused when it is parsed, with an error that names it.

  Packages: `@tessellog/core`.

- New suites for behaviour that each backend used to test on its own: `describeLogDriverRestarts` (reopening continues sequencing; a second writer is refused while one is open; a new writer is accepted after close), `describeExpiringLease` (a new writer takes over an expired lease and the stale writer fails), `describeSharedCoordinator` and `describeSharedAntispamStore` (a second instance over the same storage sees the first's state), and `describePayloadCoordinator` (missing or corrupt sequenced batches are refused). The AntispamStore suite also checks the first recorded identity's index.

  Packages: `@tessellog/driver-conformance`.

- When the witness cannot cosign, it answers 500 with the fixed body `internal error` and passes the cause to the new `onError` option (default `console.error`). Before, the 500 body carried the internal signer error.

  Packages: `@tessellog/witness`.

### Patch changes

- Each package's npm page now links to the documentation site, and its README links to the guides and its API reference.

  Packages: all.

- Depend on `@noble/curves` and `@noble/hashes` 2.x.

  Packages: `@tessellog/appender`, `@tessellog/client`, `@tessellog/core`, `@tessellog/driver-conformance`, `@tessellog/driver-object-store`, `@tessellog/driver-posix`, `@tessellog/http`, `@tessellog/static-ct`.

- `ObjectStore`, `Coordinator` and `Lease` are now defined in `@tessellog/appender` and re-exported unchanged by `@tessellog/driver-object-store`. The conformance suites check drivers against these real contracts instead of local copies.

  Packages: `@tessellog/appender`, `@tessellog/driver-conformance`, `@tessellog/driver-object-store`.

- RFC 6962 tree-head verifiers return false for a signature whose DER does not parse, instead of throwing. Before, a log could make `openNote` reject with `tlv.decode: wrong tlv` by serving such a signature.

  Packages: `@tessellog/core`.

- RFC 6962 tree-head verifiers refuse a signature whose timestamp is beyond the largest int64 (2^63 − 1 milliseconds).

  Packages: `@tessellog/core`.

- Depend on `@aws-sdk/client-s3` and `@aws-sdk/client-dynamodb` 3.1194.

  Packages: `@tessellog/driver-aws`.

- The witness client reports a 409 whose body is not a decimal size as a failure, instead of throwing on `banana` or retrying from a negative or empty size.

  Packages: `@tessellog/witness`.

## 0.2.0

### Minor changes

- `entries()` verifies whole entry bundles at once instead of one proof per entry: about 100× faster on 1,000-entry ranges and 190× on a full 50,000-entry scan. It now also refuses a bundle with missing or extra entries (previously a bundle missing its last entries ended the stream early without an error), and tampering anywhere in a bundle the range touches, even outside the range. `core` adds `rootFromTilesAndLeaves`, and inclusion proofs from tiles copy less.

  Packages: `@tessellog/client`, `@tessellog/core`.

## 0.1.2

### Patch changes

- Depend on zod 4.6.7, which fixes GHSA-mrhx-c7xc-m3w5 (high: memory exhaustion while validating oversized constrained collections). Zod 3 has no fixed release. Appender options and their defaults are unchanged.

  Packages: `@tessellog/appender`, `@tessellog/driver-aws`, `@tessellog/driver-cloudflare`, `@tessellog/http`.

- Accept Vitest 4 and 5 as well as Vitest 3, so third-party drivers can run the conformance suites on current Vitest.

  Packages: `@tessellog/driver-conformance`.

## 0.1.1

### Patch changes

- Export types that appear in public signatures, so they can be named: `BundleReader` from `@tessellog/appender`, `EntriesPath` from `@tessellog/driver-object-store` and `CtEntryCommon` from `@tessellog/static-ct`.

  Packages: `@tessellog/appender`, `@tessellog/driver-object-store`, `@tessellog/static-ct`.

## 0.1.0

### Minor changes

- First release of tessellog, a TypeScript port of Tessera: tile-based transparency logs (C2SP tlog-tiles, tlog-checkpoint, signed-note), with witnessing, antispam, migration, static CT, and POSIX, AWS and Cloudflare drivers.

  Packages: all.
