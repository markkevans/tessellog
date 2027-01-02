# Changelog

Every tessellog package shares one version number. This file lists each release's changes once, with the packages they touched. Each package's own `CHANGELOG.md` lists only the changes to that package.

## 0.14.0

### Upgrading from 0.13.2

This release settles what each package promises before 1.0 ([ADR 18](./docs/adr/0018-the-public-api-and-its-subpaths.md), [Versioning and stability](./docs/guides/stability.md)). Nothing stored needs migrating. Shut down cleanly, upgrade every `@tessellog/*` package together, then check your imports:

- **Helpers that tessellog's packages share with each other** have left the main entry points, for `/internal`, which makes no promise between releases. If you used one, copy it into your code. From `@tessellog/core`: `readCapped`, `splitLengthPrefixed`, `messageOf`, `equalBytes`, `TILE_WIDTH_BIGINT`, `bundleWidth`, `parseTilePath`, `rootFromTiles`, `rootFromTilesAndLeaves`, `verifyGrowthFromTiles`, `witnessPolicyProblem` and `quorumWitnesses`. From `@tessellog/appender`: `sameContent`, `createIdentityIndex`, `formatCollectedSize`, `parseCollectedSize`, `encodeBatchPayload` and `decodeBatchPayload`.
- **`partialBundlesPrefix`, `partialTilesPrefix` and `sameKey`** are gone from `@tessellog/core`. Use `partialPrefixesOf` for the partial directories of filled tiles.
- **Object-store parts.** Import `ObjectStore`, `Coordinator`, `Lease`, `LeaseLostError` and `createMemoryCoordinator` from `@tessellog/driver-object-store`, not `@tessellog/appender`. `driver-object-store` no longer exports `sameContent`.
- **`BundleAddress`** comes from `@tessellog/core` only.
- **Your own driver or antispam store.** Import `LogDriver`, `TreeState`, `SequencedBatch`, `IntegrationUpdate`, `EntryBundle`, `AntispamStore`, `FollowedEntry`, `TreeStateChangedError` and `CheckpointChangedError` from `@tessellog/appender/driver`, not `@tessellog/appender`.
- **audit-trail's sealing steps** are no longer exported: `sealEvent`, `openSealedEvent`, `commitmentTo`, `DOMAIN`, `canonicalJson`, `JsonValueSchema`, `AuditEventSchema`, `SessionIdSchema`, `EVIDENCE_FORMAT` and `SESSION_CLOSED`. Record events with `createAuditRecorder` and check them with `auditEvidence`.
- **`runCli`** is no longer exported from `@tessellog/cli`. Run the `tessellog` command instead.
- **Experimental features** are imported from `/experimental` paths. Add `/experimental` to the import of:
  - `formatTlogProof`, `parseTlogProof`, `verifyTlogProof`, `isValidSubtree`, `subtreeConsistencyProof`, `subtreeConsistencyProofFromTiles`, `verifySubtreeConsistency`, `parseSubtreeCosignerKey` and `parseSubtreeVerifierKey` (`@tessellog/core/experimental`);
  - `createMirror`, `createMirrorClient`, `createMemoryMirrorStore` and `MirrorStore` (`@tessellog/witness/experimental`);
  - `openPosixMirrorStore` (`@tessellog/driver-posix/experimental`) and `describeMirrorStore` (`@tessellog/driver-conformance/experimental`);
  - `exportSession`, `auditEvidence`, `EvidenceBundle` and `EvidenceBundleSchema` (`@tessellog/audit-trail/experimental`);
  - `publishRelease`, `verifyDownload`, `createReleaseWatcher`, `formatManifest`, `parseManifest`, `describeArtifact` and `MANIFEST_FORMAT` (`@tessellog/cli/experimental`).
- **`AuditEvent`** is no longer exported from `@tessellog/audit-trail`.
- **Offline proofs from a client.** `LogClient.tlogProof` and `tlogProofs` are gone. Create a maker with `createTlogProofMaker(options)` from `@tessellog/client/experimental`, passing the options you give `createLogClient`, then call `make({ index, extra })` or `makeAll({ indices, extra })`. `exportSession` takes that maker as `proofs` instead of a client as `client`, and `publishRelease` takes it as `proofs` alongside `client`.
- **Subtree signing.** `NoteSigner` and `NoteVerifier` no longer have `signSubtree` and `verifySubtree`, and `CosignedSubtree` comes from `@tessellog/core/experimental`. Parse ML-DSA-44 keys with `parseSubtreeCosignerKey` or `parseSubtreeVerifierKey` to sign or check subtrees. `createWitness` no longer answers `sign-subtree`: mount `createSubtreeSigner({ cosigners, logs })` from `@tessellog/witness/experimental` beside it. `WitnessClient.signSubtree` is now `createSubtreeSigningClient({ url, verifier }).signSubtree`, and `SubtreeSigningRequest` comes from `@tessellog/witness/experimental`. `tessellog witness` still signs subtrees with an ML-DSA-44 key; with an Ed25519 key it now answers `sign-subtree` with 404 instead of 501.
- **`decodeBase64`** returns a `Result`, like every other decoder, instead of `undefined` for text that isn't canonical base64. Check `ok` and read `value`.
- **`cosignatureVerifierKeyFrom`** is renamed `cosignatureVerifierKey`, to match `ed25519VerifierKey` and `rfc6962VerifierKey`.
- **Mirroring.** The appender's `mirroring` option is gone, and the appender now refuses options it doesn't know. Start `startMirroring({ mirrors, files: driver, fetch, onError })` from `@tessellog/witness/experimental`, pass its `published` to the appender as `onPublished`, and call its `stop()` after `appender.shutdown()`.
- **Stored formats.** Each store now records its format ([ADR 19](./docs/adr/0019-versioned-stored-formats.md)). The first time this release opens a log, antispam, witness, mirror or evidence store, it writes a one-line marker saying the store is in format 1. POSIX stores keep it in `.state/format` or `format`. There is nothing to do, and earlier releases ignore the marker. The AWS and Cloudflare drivers keep it in the bucket, at `.state/format`; the DynamoDB antispam store in the item `format#antispam`; the D1 antispam store in a `tessellog_format` table; and the file and object evidence stores in `.format` at their root or prefix.
- **`createDynamoAntispamStore`, `createFileEvidenceStore` and `createObjectEvidenceStore`** now return a promise, since they check the store's format marker: `await` them.

### Minor changes

- What a storage driver or antispam store implements has moved to `@tessellog/appender/driver` (ADR 18): `LogDriver`, `TreeState`, `SequencedBatch`, `IntegrationUpdate`, `EntryBundle`, `AntispamStore`, `FollowedEntry`, and the errors a driver throws, `TreeStateChangedError` and `CheckpointChangedError`.

  Packages: `@tessellog/appender`.

- Helpers that tessellog's packages share with each other have moved out of the main entry points into `@tessellog/core/internal` and `@tessellog/appender/internal`, which make no promise between releases (ADR 18). `partialBundlesPrefix`, `partialTilesPrefix` and `sameKey` are removed. The object-store contracts, `LeaseLostError` and `createMemoryCoordinator` are exported only from `@tessellog/driver-object-store`, and `BundleAddress` only from `@tessellog/core`. audit-trail's sealing steps and the CLI's `runCli` are no longer exported. See UPGRADING.md for each name.

  Packages: `@tessellog/appender`, `@tessellog/audit-trail`, `@tessellog/cli`, `@tessellog/core`, `@tessellog/driver-object-store`.

- Mirroring leaves the appender (ADR 18). The appender gains a stable `onPublished(publication)` option, called with each published checkpoint's bytes and size once they are stored, and loses its `mirroring` option. `startMirroring({ mirrors, files, fetch?, onError? })` in `@tessellog/witness/experimental` pushes to tlog-mirrors, fed by `onPublished` and reading from the driver. The appender now refuses options it doesn't know instead of ignoring them. `tessellog serve --mirror` behaves as before.

  Packages: `@tessellog/appender`, `@tessellog/cli`, `@tessellog/witness`.

- The file and object evidence stores record their format (ADR 19): `tessellog evidence format 1` in `.format` at the store's root or prefix, a name no session can take. `createFileEvidenceStore` and `createObjectEvidenceStore` now return a promise. A stored event's fields are now always written in the same order, with `index` last as the recorder writes them, so an event saved again from a read is stored in the same bytes.

  Packages: `@tessellog/audit-trail`.

- Experimental features, which follow standards that are still drafts, are now imported from `/experimental` paths (ADR 18): offline proofs and subtree proofs and keys from `@tessellog/core/experimental`, mirrors from `@tessellog/witness/experimental`, `@tessellog/driver-posix/experimental` and `@tessellog/driver-conformance/experimental`, audit evidence from `@tessellog/audit-trail/experimental`, and the release library from `@tessellog/cli/experimental`. `AuditEvent` is no longer exported. The API reference now documents audit-trail's `/node` and `/strands` as well. See UPGRADING.md for each name.

  Packages: `@tessellog/audit-trail`, `@tessellog/cli`, `@tessellog/core`, `@tessellog/driver-conformance`, `@tessellog/driver-posix`, `@tessellog/witness`.

- `LogClient.tlogProof` and `tlogProofs` move to `createTlogProofMaker(options)` in `@tessellog/client/experimental`, which takes the same options as `createLogClient` and makes one proof (`make`) or several against one checkpoint (`makeAll`), so nothing experimental is left on `LogClient` (ADR 18). `exportSession` takes the maker as `proofs`, and `publishRelease` takes it as `proofs` alongside `client`.

  Packages: `@tessellog/audit-trail`, `@tessellog/cli`, `@tessellog/client`.

- `tessellog fsck (--url URL | --dir DIR) --log-key KEY` checks a whole log: it rebuilds every hash tile from the entries, compares each with the tile the log serves, and checks the entries give the checkpoint's root. It takes `--policy`, `--state` and `--origin` as `verify` does, and exits 0 if all is well and 1 if not, naming the first tile or entry bundle that is wrong.

  Packages: `@tessellog/cli`.

- Subtree signing leaves the stable types (ADR 18). `NoteSigner` and `NoteVerifier` no longer have the optional `signSubtree` and `verifySubtree`, and `CosignedSubtree` moves to `@tessellog/core/experimental`; subtree keys come from `parseSubtreeCosignerKey` and `parseSubtreeVerifierKey`. `createWitness` answers only `add-checkpoint`: `createSubtreeSigner` in `@tessellog/witness/experimental` serves `sign-subtree`, and `createSubtreeSigningClient` replaces `WitnessClient.signSubtree`. `tessellog witness` still signs subtrees with an ML-DSA-44 key.

  Packages: `@tessellog/cli`, `@tessellog/core`, `@tessellog/witness`.

- `LogClient.checkLog()` checks a whole log, like Tessera's `fsck`. After the checks `latestCheckpoint` makes, it reads every entry bundle in order, rebuilds the tree from the entries, and requires every tile the log serves to match the rebuilt one byte for byte, and the rebuilt root to be the checkpoint's. It returns the checkpoint, or names the first file that doesn't match: `tile tile/0/001 does not match entry bundle tile/entries/001`, `tile tile/1/000.p/2 does not match the tiles below it`, a missing tile or bundle, or a bundle with the wrong number of entries. It keeps only the right-hand edge of the tree in memory.

  Packages: `@tessellog/client`.

- `decodeBase64` returns a `Result`, like every other decoder, instead of `undefined` for text that isn't canonical base64. `cosignatureVerifierKeyFrom` is renamed `cosignatureVerifierKey`, to match `ed25519VerifierKey` and `rfc6962VerifierKey`.

  Packages: `@tessellog/core`.

- The POSIX log, antispam, witness and mirror stores record their format (ADR 19). Opening a store writes `tessellog <kind> format 1` to `.state/format`, or to `format` for the other stores, the first time, and refuses a store marked with a format newer than this release reads, or with a marker it can't read.

  Packages: `@tessellog/core`, `@tessellog/driver-posix`.

- The AWS and Cloudflare drivers and their antispam stores record their format (ADR 19). A log keeps `tessellog log format 1` at `.state/format` in its bucket, checked after the lease is taken and released again if the check fails. The DynamoDB antispam store keeps its marker in the item `format#antispam`, and the D1 one in a `tessellog_format` table. `createDynamoAntispamStore` now returns a promise.

  Packages: `@tessellog/driver-aws`, `@tessellog/driver-cloudflare`, `@tessellog/driver-object-store`.

### Patch changes

- Types that public functions take or return are now exported, so the API reference can show them: `Hashes` from core, `PeerOptions` (the options of `createWitnessClient` and `createMirrorClient`) from witness, `KmsSignerOptions` from signer-aws-kms, and `R2PutOptionsLike` from driver-cloudflare.

  Packages: `@tessellog/core`, `@tessellog/driver-cloudflare`, `@tessellog/signer-aws-kms`, `@tessellog/witness`.

## 0.13.2

### Patch changes

- The POSIX driver removes its temporary files when a write fails, instead of leaving `<file>.tmp-<id>` behind after every storage error: when writing or syncing the temporary file fails, when renaming it into place fails, and, for a sequenced batch, the other half of the pair too. A failed integration now waits for its other tile and bundle writes to finish before it reports the failure and releases the lock, rather than leaving them running.

  Packages: `@tessellog/driver-posix`.

- The mirror client stops when a mirror reports a next entry beyond the checkpoint it is pushing, with `mirror NAME reported next entry N, beyond the checkpoint's SIZE entries`. It used to count any larger next entry as progress, so a faulty or hostile mirror could keep it sending requests forever.

  Packages: `@tessellog/witness`.

## 0.13.1

### Patch changes

- The mirror works out each entry package of an upload as it reads it, and the mirror client only the packages it sends, instead of listing every package in the upload's range first. A short request against a large pending checkpoint used to cost the mirror memory in proportion to the range (about 400 MB for a billion entries), and a range of 2^40 entries failed with a 500.

  Packages: `@tessellog/witness`.

## 0.13.0

### Upgrading from 0.12.0

Nothing stored needs migrating. Shut down cleanly, upgrade every `@tessellog/*` package together, then check these:

- **Appender options.** Rename `batching.maxSize` to `batching.writeAtSize` and `batching.maxAge` to `batching.writeAtAge`. The old names are now refused when the appender starts, instead of being ignored.
- **Your own `ObjectStore`.** Add `list(prefix)`, which returns every key under the prefix in order. An audit-trail evidence bucket now needs list permission (`s3:ListBucket` on S3), and an `EvidenceObjects` store needs `create`.
- **Your own driver built on core's partial-tile helpers.** Pass the entries path to `partialBundlesPrefix`, `partialPathsOf` and `partialPrefixesOf`; use `entriesPath` for the standard layout.
- **`publishRelease`.** Pass `logVerifier`, and `witnessPolicy` if you use one. It returns a `PublishOutcome`: check `kind` (`published`, `failed` or `incomplete`) instead of `ok`, and read the release from `release`.
- **`tessellog release publish`** exits 2 when the log hasn't published the release yet. Run it again later rather than treating it as a failure.
- **Monitors.** `Poll` now has `stale`. Code that builds a `Poll`, or compares one whole, needs the new field.
- **`LeaseLostError`** no longer takes a message.
- **Scripts reading `tessellog serve`, `witness` or `mirror` errors.** Background errors are now `error: <message>`, without the error's class name.
- **Tests using the in-memory driver or coordinator.** Reading sequenced entries from below the collected size now throws a `RangeError`.

### Minor changes

- `batching.maxSize` and `batching.maxAge` are now `batching.writeAtSize` and `batching.writeAtAge`. Neither was a maximum: they say when the appender starts storing a batch, and entries that arrive during a write join the next batch, which `pushback.maxOutstanding` bounds. The old names are refused rather than ignored.

  Packages: `@tessellog/appender`, `@tessellog/driver-conformance`.

- `status()` reports `healthy`, which is false while there has been a background failure since the last checkpoint was published, so health checks no longer compare timestamps themselves. A background failure that keeps happening is passed to `onError` once, then again only when its message changes, when it returns after a publication, or after `errorRepeatInterval` (a new option, five minutes by default). It used to be reported on every attempt.

  Packages: `@tessellog/appender`.

- The in-memory driver and the in-memory coordinator now share one sequencer, `createMemoryCoordinator`, which moved to `@tessellog/appender` (`@tessellog/driver-object-store` still exports it). A read from below the collected size throws a `RangeError`. It used to return the retained entries labelled with the requested index.

  Packages: `@tessellog/appender`, `@tessellog/driver-conformance`, `@tessellog/driver-object-store`.

- `ObjectStore` has a new method, `list(prefix)`, which returns every key under a prefix in order, across as many pages as the store needs. The S3, R2 and memory object stores implement it, `R2BucketLike` gains `list`, and `describeObjectStore` checks it. The audit trail's object evidence store uses it: `read` and `forget` used to stop at the first missing sequence number, so a gap in a session's numbering, or a `forget` that stopped part-way, hid every later event and left its record and salt behind. The evidence bucket now needs list permission (`s3:ListBucket` on S3).

  Packages: `@tessellog/appender`, `@tessellog/audit-trail`, `@tessellog/driver-aws`, `@tessellog/driver-cloudflare`, `@tessellog/driver-conformance`, `@tessellog/driver-object-store`.

- Core exports `bundleWidth(index, size)`, the width of entry bundle `index` in a tree of `size` entries. The appender's follower, migration and mirroring, the client's streaming and core's own tile reading all use it instead of their own copies of the rule. `LeaseLostError` no longer takes a message, since its message never varied.

  Packages: `@tessellog/appender`, `@tessellog/client`, `@tessellog/core`.

- `verifyGrowth` and `verifyGrowthFromTiles` (core) check that one tree head grew from another, including that an empty tree has the empty root. The client, the appender, the witness and `checkLogInvariants` all use them. The client, the appender and `checkLogInvariants` used to accept an empty checkpoint with any root.

  Packages: `@tessellog/appender`, `@tessellog/client`, `@tessellog/core`, `@tessellog/driver-conformance`, `@tessellog/witness`.

- `EvidenceObjects` now needs `create`, as every `ObjectStore` has, and the object evidence store saves an event with it. Two writers saving the same event at once can no longer both succeed: the second is refused with `session … already has event …`. The file evidence store refuses an event it already holds with that same `RangeError`, instead of the file system's `EEXIST`, so all three stores fail the same way.

  Packages: `@tessellog/audit-trail`.

- `publishRelease` takes the log's `logVerifier` (and optionally `origin` and `witnessPolicy`) and returns a `PublishOutcome`: `published` (with the release), `failed` or `incomplete`. It succeeds only when the proof it returns verifies the manifest it just signed, as `verifyDownload` checks it. A release beyond the log's latest checkpoint, as after a 202 reply, or a proof that doesn't meet the witness policy, is incomplete, and `tessellog release publish` then exits 2. A log could make it return a proof for another entry, or from a checkpoint it had not checked.

  Packages: `@tessellog/cli`.

- A monitor's `Poll` says whether the log served a checkpoint older than the one it trusts: `stale: true`, with the `served` checkpoint, or `stale: false`. `tessellog monitor` prints a warning when it is stale, so a log or mirror that has stopped growing or gone back is visible.

  Packages: `@tessellog/cli`, `@tessellog/client`.

- `openCheckpoint` also returns `signedNote`, the signed checkpoint exactly as it was given. The client's trust store saves that, so the stored checkpoint matches what the log served byte for byte, even when an unknown witness's signature line comes before the log's. The file trust store takes over a crashed process's lock through a claim file and re-checks the lock before deleting it, so two processes can no longer both take it over and both save. A store whose folder doesn't exist now fails with `cannot lock the trust store PATH: ENOENT …` at once, instead of blaming another process after a second.

  Packages: `@tessellog/client`, `@tessellog/core`.

- Core exports `witnessPolicyProblem({ signatures, policy, logKey })`, which says why a checkpoint's cosignatures don't satisfy a witness policy, or returns `undefined` when they do. `verifyTlogProof` and the client's checkpoint check both use it, so their messages can't drift apart.

  Packages: `@tessellog/client`, `@tessellog/core`.

- Core exports `success(value)` and `failure(error)`, which build a `Result`. The other packages use them instead of writing result objects by hand.

  Packages: `@tessellog/core`.

- `partialBundlesPrefix`, `partialPathsOf` and `partialPrefixesOf` now require the entries path, so a driver with its own layout can't fall back to tlog-tiles paths by leaving it out. Pass `entriesPath` for the standard layout.

  Packages: `@tessellog/core`.

- `@tessellog/driver-object-store` exports `DEFAULT_LEASE_DURATION_MS` (60 seconds), the lease the AWS and Cloudflare drivers take when given no `leaseDuration`. `checkLogInvariants` reads each tile once per check, however many entries and checkpoints need it, so it no longer fans out one read per proof step against a remote store.

  Packages: `@tessellog/driver-conformance`, `@tessellog/driver-object-store`.

### Patch changes

- The appender refuses a driver without `collectGarbage` when it starts, rather than reporting an error from every garbage-collection run. `status().unpublishedEntries` is no longer negative when this process has published a checkpoint but never integrated. `awaitPublication` removes its listener from the caller's signal once the wait is over, so a long-lived signal no longer collects one per call. Overlapping sequenced batches are reported as `sequenced batches overlap: index N is stored more than once`, not as missing entries.

  Packages: `@tessellog/appender`.

- The in-memory coordinator ignores a request to forget entries before a smaller size than it already has, as the DynamoDB and D1 coordinators do. It used to move its retained index back, so later entries were read and numbered from the wrong place. The conformance suites check this, and that every log driver refuses to collect garbage up to a smaller size.

  Packages: `@tessellog/appender`, `@tessellog/driver-conformance`.

- The appender refuses a stored entry bundle that holds more or fewer entries than its width, when it extends a partial bundle, follows entries for antispam, migrates a log or pushes to a mirror. A partial bundle that had lost its last entries used to be extended without them, so the log signed a checkpoint its bundles didn't match.

  Packages: `@tessellog/appender`.

- `auditEvidence` reports evidence proven against two different trees of the same size as `the log signed 2 different trees of size N, so it has shown different readers different logs`, instead of asking for the evidence to be exported again. The file store's `read` returns `undefined` for a session that holds no events, as the other stores do, so a session whose first add failed can be started again. The file store syncs every folder it creates, and the one that holds them. `record` resolves once its event is saved, even if clearing the pending copy fails, so the session's numbering carries on rather than every later record failing.

  Packages: `@tessellog/audit-trail`.

- `keygen` writes the public key first and removes it if the private key can't be written, so a failed run never leaves a private key whose public half was not saved. `witness` sends the witness's background errors, such as storage it can't write, to its error output with the `error:` prefix, as `serve` and `mirror` do. Millisecond options such as `--interval-ms` and `--checkpoint-interval-ms` refuse values above 2147483647, which Node's timers would turn into 1 ms.

  Packages: `@tessellog/cli`.

- `serve`, `witness`, `mirror` and `append` release what they opened when they fail. `serve` on a port already in use used to keep running in the background, holding the log's lock and publishing checkpoints, and `witness` and `mirror` kept their stores locked; `append` with a file too large to add left its appender running, and the files it had already added unpublished.

  Packages: `@tessellog/cli`.

- `serve`, `witness` and `mirror` report a background error as `error: <message>`, without the error's class name in front (`error: Error: …` before).

  Packages: `@tessellog/cli`.

- `verifyEntry`, and so `tessellog verify`, now says what a failed inclusion check means: "the entry is not the one at index N", followed by the detail.

  Packages: `@tessellog/cli`, `@tessellog/client`.

- `inclusionProofFromTiles` refuses a negative leaf index instead of returning leaf 0's proof. `rfc6962VerifierKey` refuses a public key that isn't a P-256 SubjectPublicKeyInfo, such as the bare 65-byte point, so it can no longer format a verifier key that every reader rejects. `formatTlogProof` refuses more than 63 hashes, which `parseTlogProof` would refuse. An ML-DSA-44 cosigner whose name is over 255 bytes now fails with `the cosigner name NAME is over 255 bytes` from both `sign` and `signSubtree`, instead of blaming the log's name or the checkpoint.

  Packages: `@tessellog/core`.

- Inclusion and consistency proofs, from leaves and from tiles, are now built by the subtree consistency proof code, of which they are special cases. The proofs are unchanged.

  Packages: `@tessellog/core`.

- Two programs that start at once can no longer both take over a lock left by a crashed writer: a takeover now claims `.state/lock.takeover-<pid>` first and removes the old lock only if it still names the crashed process. A process also recognises its own lock when it opens the same directory by another path, such as a symbolic link, instead of taking it over. This applies to the log driver and to the POSIX witness and mirror stores.

  Packages: `@tessellog/driver-posix`.

- The POSIX witness and mirror stores refuse every write once closed (`the POSIX witness store is closed`, `the POSIX mirror store is closed`), as the POSIX driver already did. A request still running when a store closed could otherwise write without the lock, racing a new store opened on the same folder.

  Packages: `@tessellog/driver-posix`.

- The witness and mirror share one request-size cap, one guard that reports a failure and answers 500, one add-checkpoint request body, one check of a peer's cosignature and one split of an upload into 256-entry packages, instead of a copy each. The mirror uses core's tile width, hash size and entry bundle encoding.

  Packages: `@tessellog/witness`.

## 0.12.0

### Minor changes

- The POSIX and object-store drivers frame and check sequenced batches with one shared pair of functions, `encodeBatchPayload` and `decodeBatchPayload`, exported from `@tessellog/appender`. Stored batches are unchanged on disk and in object storage. **Breaking:** `@tessellog/driver-object-store` no longer exports `encodeEntries` and `decodeEntries`; use the appender's functions. `readStoredBatch` now refuses a recorded hash that isn't hex with its own message.

  Packages: `@tessellog/appender`, `@tessellog/driver-object-store`, `@tessellog/driver-posix`.

- `createMirror` (experimental) runs a C2SP tlog-mirror. It takes a log's checkpoints through `add-checkpoint` without cosigning them, takes the entries through `add-entries` in 256-aligned packages, checking each package's subtree consistency proof before storing it, and cosigns a checkpoint only once its stored tiles reproduce the checkpoint's root. It answers 202 after a partial upload and 409 with where to resume, with a ticket that lets a client finish an upload after the pending checkpoint moves on, accepts gzip-compressed uploads, never moves its checkpoint back, and serves its copy of each log through tlog-tiles under the SHA-256 of the origin. `createMirrorClient` pushes a log to a mirror, resuming from its 409 and 202 replies, and the appender's `mirroring` option pushes every published checkpoint and its entries to a list of mirrors. `tessellog mirror` runs a mirror, and `tessellog serve --mirror "KEY URL"` pushes to one. `createMemoryMirrorStore` holds a mirror in memory, `openPosixMirrorStore` (driver-posix) keeps it in a directory laid out as the mirror serves it, and `describeMirrorStore` (driver-conformance) checks any `MirrorStore`. In core, `parseTilePath` reads a canonical tile or entry bundle path.

  Packages: `@tessellog/appender`, `@tessellog/cli`, `@tessellog/core`, `@tessellog/driver-conformance`, `@tessellog/driver-posix`, `@tessellog/witness`.

- `recordAgent({ agent, session })`, from the new `@tessellog/audit-trail/strands` entry, records an AWS Strands agent into an audit trail as it works: each prompt, model reply, tool call and tool result, in order. `@strands-agents/sdk` (1.29 or later) is an optional peer dependency, so the main entry doesn't need it.

  Packages: `@tessellog/audit-trail`.

- ML-DSA-44 subtree cosignatures (c2sp.org/tlog-cosignature): `parseSubtreeCosignerKey` returns a cosigner that can also `signSubtree`, and `parseSubtreeVerifierKey` a verifier with `verifySubtree`. A subtree cosignature covers a log's subtree `[start, end)` and its hash, with a zero timestamp; it is the raw ML-DSA-44 signature a witness's `sign-subtree` endpoint returns. Both refuse Ed25519 keys, which can't sign subtrees. Go's subtree cosignatures (transparency-dev/formats) verify.

  Packages: `@tessellog/core`.

- Subtree consistency proofs (experimental), from draft-ietf-plants-merkle-tree-certs §4: `isValidSubtree`, `subtreeConsistencyProof` (from leaves), `subtreeConsistencyProofFromTiles` and `verifySubtreeConsistency`. A subtree consistency proof shows that a tree contains the subtree `[start, end)`; tlog-mirror and witness subtree signing use them. They build the same proofs as Go's `filippo.io/torchwood` for every valid subtree of trees up to 130 leaves. The draft may change, so these may change in a minor release.

  Packages: `@tessellog/core`.

- The witness serves tlog-witness's optional `sign-subtree` endpoint when one of its cosigners has an ML-DSA-44 key, and answers 501 otherwise. It signs a subtree `[start, end)` of a checkpoint it has cosigned, once the subtree consistency proof checks out, answering 400, 403, 404 or 422 as the spec orders. The witness client gains `signSubtree`, which returns the subtree cosignature only once it verifies. In core, `NoteSigner` gains an optional `signSubtree` and `NoteVerifier` an optional `verifySubtree`; ML-DSA-44 keys have both, and an ML-DSA-44 signer now carries its `verifier`. Interop runs both ways against transparency-dev/witness.

  Packages: `@tessellog/core`, `@tessellog/witness`.

### Patch changes

- Ed25519 verifier keys with a torsion component (mixed order) are refused when they are parsed, as small-order keys already were, and a signature whose R has a torsion component no longer verifies. Before, tessellog's cofactored check accepted such a signature, made by the key's owner, which Go's `crypto/ed25519` and OpenSSL refuse; now it gives the same answer as Go on every key it accepts. No honest key or signature is affected. The refusal message now reads "it has small order, a torsion component or a non-canonical encoding".

  Packages: `@tessellog/core`.

## 0.11.0

### Minor changes

- Batches adapt to load. Only one batch is sequenced at a time, as before, but entries that arrive while it is being stored now all go into the next batch, even beyond `batching.maxSize`, instead of queueing up as further batches of `maxSize`. A quiet log behaves as before. On disk, a busy log with the default settings went from about 8,100 to 18,000 entries a second.

  Packages: `@tessellog/appender`.

- `appender.status()` reports the integrated and published sizes, how many entries are waiting to be published, when the last checkpoint was written and the most recent background failure, so a health check can see a stuck log from inside the writer.

  Packages: `@tessellog/appender`.

- A driver that loses a compare-and-swap now rejects with `TreeStateChangedError` (the tree moved on from `fromSize`) or `CheckpointChangedError` (the stored checkpoint isn't `replaces`), both exported from `@tessellog/appender`. The messages are unchanged. The conformance suite checks the error's name as well as its message, so a third-party driver must throw these classes.

  Packages: `@tessellog/appender`, `@tessellog/driver-conformance`, `@tessellog/driver-object-store`, `@tessellog/driver-posix`.

- A new, empty log publishes its empty checkpoint before it integrates anything. After that, an appender that finds entries but no stored checkpoint refuses to sign ("no checkpoint is stored, but the tree already holds N entries"), because a deleted checkpoint looks the same and signing would let whoever deleted it choose the history. After a migration, start the appender once with the new `firstPublication: true` option.

  Packages: `@tessellog/appender`.

- The appender exports `LeaseLostError`, which a `Lease` throws from `renew` when another writer holds the lease. The DynamoDB and D1 leases now throw it. A leased driver treats only that as a lost lease; other renewal failures, such as a throttled request, go to `onError` and are retried until a whole lease duration passes without a successful renewal.

  Packages: `@tessellog/appender`, `@tessellog/driver-aws`, `@tessellog/driver-cloudflare`, `@tessellog/driver-object-store`.

- The appender trusts the stored checkpoint only if this log's key signed it. Before, it parsed the checkpoint without checking the signature, so someone who could write the storage but didn't have the key could replace it with an unsigned checkpoint for the empty tree, or a forged one, and turn off the check that stops the log signing a different history. **Breaking:** `NoteSigner` gains an optional `verifier`, which the signers made from keys (`parseSignerKey`, `signerFromKey`, `createRFC6962Signer`, `createRFC6962SignerFrom`) and both KMS signers carry. `createAppender` takes `logVerifier`, which defaults to `signer.verifier`; a custom signer without one must pass it, and a verifier for another key is refused. A stored checkpoint that this key didn't sign stops publication with "the stored checkpoint isn't signed by this log's key".

  Packages: `@tessellog/appender`, `@tessellog/core`, `@tessellog/signer-aws-kms`.

- **Breaking for custom object stores:** `ObjectStore` gains `create(key, data)`, which writes only if nothing is stored under the key and returns whether it did (`If-None-Match: *` on S3, `onlyIf: { etagDoesNotMatch: "*" }` on R2). The object-store driver now writes tiles and entry bundles with it. An object that is already there with the same content, as after a crash, is accepted. Different content is refused with "refusing to replace …, which already holds different content", as the POSIX driver does. If the store refuses the write itself, as an R2 bucket lock does, the driver accepts the object when it already holds the same content. `describeObjectStore` checks `create`.

  Packages: `@tessellog/appender`, `@tessellog/driver-aws`, `@tessellog/driver-cloudflare`, `@tessellog/driver-conformance`, `@tessellog/driver-object-store`.

- `equalBytes(a, b)` compares two byte arrays, and `fromHex(hex)` decodes lowercase hex into bytes, returning a `Result`. The client, the appender's `sameContent` and core's proof checks use `equalBytes`, and `tessellog proof verify --leaf-hash` uses `fromHex`.

  Packages: `@tessellog/appender`, `@tessellog/cli`, `@tessellog/client`, `@tessellog/core`.

- Errors thrown or rejected with something other than an `Error`, such as a custom `fetch` rejecting with a string, are now reported by what they were rather than as "undefined"; core exports `messageOf`. `openSealedEvent` and `auditEvidence` try every key given for an actor, so evidence signed after a key rotation verifies when the auditor holds both keys.

  Packages: `@tessellog/appender`, `@tessellog/audit-trail`, `@tessellog/cli`, `@tessellog/client`, `@tessellog/core`, `@tessellog/witness`.

- The witness refuses a request body larger than `maxRequestBytes` (1 MiB by default) with 413, without reading it all. The witness client refuses a reply larger than `maxReplyBytes` (256 KiB by default) and takes an abort signal; the appender uses it so a witness that doesn't answer within the timeout has its request cancelled, not just ignored.

  Packages: `@tessellog/appender`, `@tessellog/witness`.

- When the add behind `record` rejects, the recorder clears the pending event, so `resumeSession` no longer adds an event the caller was told had failed. A pending event is still finished after the process stops part-way through. A verified audit of a session with no closing event now says so: "…, but the session has no closing event, so later events may have been left out". The file evidence store writes each file to a synced temporary file and renames or links it into place, so a power cut can't leave a truncated event or pending file.

  Packages: `@tessellog/audit-trail`.

- A release signed with a stolen key under another project name was accepted by `release verify` and missed by `release watch --project`. **Breaking:** `release verify` and `verifyDownload` now require the expected project (`--project NAME`, `project`) and refuse a manifest for any other. `release watch` and `createReleaseWatcher` now alert on every unpublished manifest signed with the key, whatever its project, and no longer take `--project` or `project`.

  Packages: `@tessellog/cli`.

- The trust store can no longer move backwards when checks run at the same time. Two checks sharing a store used to save in the order they finished, so a slower one could put an older checkpoint back, after which a fork of that older point was accepted. **Breaking for custom stores:** `CheckpointStore.save(signedCheckpoint, replaces)` must write only if the store still holds `replaces`, and return whether it did. When the store has changed, the client checks again against what it holds now and doesn't save an older checkpoint over a newer one; a monitor reports the change. `createFileCheckpointStore` takes a lock file, `<path>.lock`, so two processes can share one `--state` file, and treats a lock older than 30 seconds as left by a crash.

  Packages: `@tessellog/cli`, `@tessellog/client`.

- The HTTP fetcher gives up on a request after `timeout` (30 seconds by default) and refuses a tile larger than 8 KiB, a checkpoint larger than 1 MiB and an entry bundle larger than `maxResponseBytes` (64 MiB by default), so a slow or hostile log can't hang a verifier or exhaust its memory. Core exports `readCapped`, the capped stream reader the fetcher, the HTTP handler and the witness now share.

  Packages: `@tessellog/client`, `@tessellog/core`, `@tessellog/http`, `@tessellog/witness`.

- The trust store keeps the checkpoint exactly as the log signed it, so if the log later rewrites its history you hold signed evidence. **Breaking for custom stores:** `CheckpointStore` now loads and saves the signed checkpoint as text (`load(): Promise<string | undefined>`, `save(signedCheckpoint: string)`), and `createMemoryCheckpointStore` takes text. A state file written by an older version, which holds only the checkpoint's text, is still read and is replaced with the signed checkpoint on the next save.

  Packages: `@tessellog/client`.

- `noteText(note)` gives the text a signed note's signatures cover, split at the last blank line as `openNote` does. The witness client and the client's trust store use it, and the witness cosigns the text it has just verified rather than slicing the request again.

  Packages: `@tessellog/client`, `@tessellog/core`, `@tessellog/witness`.

- `createKmsRFC6962Signer` signs static-CT checkpoints with an ECDSA P-256 key held in AWS KMS (key spec `ECC_NIST_P256`), refusing other key types, key-agreement keys and log names a verifier key would spell differently, and checking every signature KMS returns. Core exports `createRFC6962SignerFrom`, which builds an RFC 6962 signer around any function that signs the tree-head input; `createRFC6962Signer` now uses it.

  Packages: `@tessellog/core`, `@tessellog/signer-aws-kms`.

- Entry bundles and sequenced batches are decoded without recursion, so a batch of very many entries no longer overflows the stack and leaves a log unable to restart. Core exports `splitLengthPrefixed`, the one decoder they now share.

  Packages: `@tessellog/core`, `@tessellog/driver-object-store`, `@tessellog/driver-posix`.

- New package `@tessellog/signer-aws-kms`: `createKmsSigner` signs checkpoints with an Ed25519 key held in AWS KMS (key spec `ECC_NIST_EDWARDS25519`), so the log's private key never reaches the writer. It refuses keys of any other type and checks every signature KMS returns. Core exports `ed25519VerifierKey`, which formats a verifier key from a name and a raw Ed25519 public key.

  Packages: `@tessellog/core`, `@tessellog/signer-aws-kms`.

- Every sequenced batch must record its payload's hash. Batches reserved by versions before the hash was added are refused as corrupt instead of being checked on their count alone: a DynamoDB reservation without `hash`, and a POSIX batch file without its header. The D1 coordinator no longer adds a `hash` column to an older `tessellog_batches` table, and the column is `NOT NULL` in new databases. Integrate or discard pending batches before upgrading a log written by such a version.

  Packages: `@tessellog/driver-aws`, `@tessellog/driver-cloudflare`, `@tessellog/driver-object-store`, `@tessellog/driver-posix`.

- Each sequenced batch's reservation in DynamoDB or D1 now records a SHA-256 of its payload, and reading a batch checks the payload's entry count and hash against the reservation. Before, someone who could write the bucket's `.state/` could replace entries that were already acknowledged, or add extra entries that moved later ones onto other indices, and the appender signed the result. A mismatch is now refused as "corrupt sequenced batch …: its entries don't match what was sequenced". Batches reserved by older versions have no hash and are checked on their count. Opening a D1 coordinator adds the new `hash` column to an existing `tessellog_batches` table. `@tessellog/driver-object-store` exports `decodeSequencedBatch` and `payloadHash` for other coordinators, and `describePayloadCoordinator` checks empty, substituted and extended payloads.

  Packages: `@tessellog/driver-aws`, `@tessellog/driver-cloudflare`, `@tessellog/driver-conformance`, `@tessellog/driver-object-store`.

- The cloud lease now covers the life of the writer. **Breaking:** `createLeasedDriver` takes `leaseDuration` (with optional `clock` and `onError`) and renews the lease every third of it. Before, the lease was renewed only by integration, so a quiet log lost it after 60 seconds while still publishing, and a second writer could open the log beside it. A `Lease` reports another owner by throwing the new `LeaseLostError`; then `sequence`, `writeIntegration`, `writeCheckpoint` and `collectGarbage` reject with "lost the single-writer lease", so restart the writer. Other renewal failures go to `onError` and are retried, and writes stop only if no renewal succeeds for a whole lease duration. The AWS and Cloudflare drivers take an optional `onError`. `close()` stops the timer.

  Packages: `@tessellog/driver-aws`, `@tessellog/driver-cloudflare`, `@tessellog/driver-object-store`.

- The object-store, AWS and Cloudflare drivers take `keepPartialTiles: true`, which stops garbage collection deleting partial tiles while it still clears integrated entries from `.state/`. Use it under an R2 bucket lock on `tile/`. The operations guide explains how to lock a log's stored files with S3 Object Lock or R2 bucket locks. The AWS driver's conformance suite now also runs on a bucket with Object Lock in compliance mode.

  Packages: `@tessellog/driver-aws`, `@tessellog/driver-cloudflare`, `@tessellog/driver-object-store`.

- `storeBatchPayload` and `readStoredBatch` replace `decodeSequencedBatch` and `payloadHash`: they name, store, read and check a sequenced batch's payload in one place, and the DynamoDB and D1 coordinators both use them.

  Packages: `@tessellog/driver-aws`, `@tessellog/driver-cloudflare`, `@tessellog/driver-object-store`.

- `faultyDriver` takes two new fault kinds, `land-then-fail` and `land-then-crash`, which let the chosen call reach the real driver and then report a failure, as storage that times out after writing does.

  Packages: `@tessellog/driver-conformance`.

- Sequenced batches carry their entry count and a SHA-256 of their entries, checked when the log opens, and a batch with no entries is corrupt. The next index is recorded in `.state/next` and is never below the tree size, so a deleted or emptied batch file can no longer make the log hand out an index twice. Batches written by older versions are still read. Hidden files such as `.DS_Store` in `.state/sequenced` are ignored, and other unexpected files stop the driver opening instead of being misread. `sequence([])` no longer writes a file. On the POSIX benchmark the extra write costs about 8% of throughput.

  Packages: `@tessellog/driver-posix`.

### Patch changes

- A checkpoint write that landed but reported an error, such as a timeout after an S3 put or a failed directory sync after the rename, stopped publication until restart: every later write was refused as "the checkpoint changed while publishing". When a write fails, the publisher now reads the stored checkpoint, and if it holds exactly the checkpoint just written, carries on from it. The original error still goes to `onError`. A stored checkpoint it didn't write still stops publication.

  Packages: `@tessellog/appender`.

- Before extending the right-edge partial entry bundle, the integrator checks each stored entry's leaf hash against the level-0 tile it has just verified against the root. Before, an entry altered at rest was copied into the next bundle and eventually into a full bundle that can only be written once, with nothing reported. A mismatch is now refused as "the stored entry bundle … doesn't match its tile".

  Packages: `@tessellog/appender`.

- The publisher checks that the stored tiles reproduce the tree state before every signature. Before, that check ran only before integrating new entries, so with nothing to integrate and a stored checkpoint for the empty tree, or none, a tampered tree state was signed as it stood.

  Packages: `@tessellog/appender`.

- Garbage collection deletes partial entry bundles at the driver's own `entriesPath`, so static-CT data tiles (`tile/data/…`) are collected too. `partialPathsOf`, `partialPrefixesOf` and `partialBundlesPrefix` take an optional entries path. A damaged `.state/gc`, or one ahead of the size being collected, no longer fails with a bare `SyntaxError` or `RangeError`: integrated sequencing state is still cleared, then collection reports the problem and how to fix it. The POSIX antispam store ignores hidden files such as `.DS_Store` in its segments folder and refuses any other file it doesn't recognise.

  Packages: `@tessellog/appender`, `@tessellog/core`, `@tessellog/driver-object-store`, `@tessellog/driver-posix`.

- Migration refuses a source entry bundle that holds fewer entries than its width before copying any of it. It used to copy the short bundle and shift every later entry to the wrong index in the target.

  Packages: `@tessellog/appender`.

- Pushback now counts only the entries this appender accepted and that aren't yet in the tree. A backlog left by a previous run could previously drive the count below zero and let far more entries in than `pushback.maxOutstanding` allows.

  Packages: `@tessellog/appender`.

- Pushback no longer copies its list of acknowledged entries on every `add`. With thousands of entries in flight, that copy took nearly half the CPU time spent appending.

  Packages: `@tessellog/appender`.

- The POSIX and object-store drivers record garbage collection in one format, a decimal size and a newline (`3\n`), written by `formatCollectedSize` and read by `parseCollectedSize`, both exported from `@tessellog/appender`. The object-store driver used to write the size without a newline; a marker in that form is now reported as corrupt, so delete it to collect partial tiles from the start.

  Packages: `@tessellog/appender`, `@tessellog/driver-object-store`.

- An `add` still waiting on the antispam store when `shutdown()` began could be sequenced and acknowledged after shutdown returned and the lock was released, so the next writer acknowledged another entry at the same index. The appender now checks again just before an entry is batched, and the POSIX and leased drivers refuse writes after `close()`.

  Packages: `@tessellog/appender`, `@tessellog/driver-object-store`, `@tessellog/driver-posix`.

- `JsonValueSchema`, and so `sealEvent`, refuse content with a key named `__proto__`, which used to be dropped from the sealed record without a word, and content that contains itself. `sealEvent` reports an invalid event as a `RangeError` naming each problem, and opening a record with such a key reports it rather than "record is not canonical JSON".

  Packages: `@tessellog/audit-trail`.

- Reading a request body, an object store's evidence and DynamoDB pages no longer copies an array on every step. A full-size entry sent one byte at a time used to cost a server several seconds of CPU per request; it now takes milliseconds.

  Packages: `@tessellog/audit-trail`, `@tessellog/driver-aws`, `@tessellog/http`.

- `verifyInclusion` and `verifyConsistency` refuse negative indices and sizes, and proof hashes that aren't 32 bytes. `auditEvidence` reports a gap in a session's numbering as a range ("missing events 5 to 9") found by sorting, instead of counting through every number up to the highest: forged evidence with an event numbered in the billions used to run the auditor out of memory.

  Packages: `@tessellog/audit-trail`, `@tessellog/core`.

- A `--help` or `-h` after `--` is a file name, not a request for help, so `tessellog append … -- -h` adds the file `-h`.

  Packages: `@tessellog/cli`.

- HTTP hardening from an external review. The HTTP fetcher and the witness client refuse redirects (`redirect: "error"`), so a log or witness can't send a monitor or an appender's next request to another host; a redirect is reported against the configured URL, without its body. `serveNode` answers 500 when a handler fails before its headers are sent, and drops the connection if the failure comes later, instead of leaving the request hanging. The witness handler returns a fixed "internal error" 500 when its store fails, and reports the error to `onError`. The log handler answers `HEAD` with no body and the `content-length` that `GET` would send.

  Packages: `@tessellog/client`, `@tessellog/http`, `@tessellog/witness`.

- `encodeTileLeaf` and `merkleTreeLeafHash` throw `RangeError` for a timestamp outside 64 bits, an issuer key hash that isn't 32 bytes, and a certificate, precertificate or fingerprint chain too long for its length prefix, instead of wrapping them. The static-CT layout refuses an empty certificate or precertificate at `add`. `proveInclusion` returns a failed result for an entry the layout can't hash, instead of rejecting.

  Packages: `@tessellog/client`, `@tessellog/static-ct`.

- `parsePolicy` refuses a second witness whose key has the same name and 32-bit key ID as another witness's, since cosignatures are matched by name and key ID and one cosigner could otherwise count for both. Two such keys can be found in seconds.

  Packages: `@tessellog/core`.

- `parsePolicy` no longer throws, or returns something that isn't a result, for a line whose keyword names an object property such as `valueOf` or `__proto__`. It reports `unknown keyword` like any other word. Found by the new property-based tests of every untrusted parser.

  Packages: `@tessellog/core`.

- `parseTlogProof` no longer reads hash lines by recursion, so a very long proof returns a failure instead of overflowing the stack, and it refuses more than 63 hashes, the most a proof for an index below 2^63 can need.

  Packages: `@tessellog/core`.

- DynamoDB index reservation adds jitter to its backoff. Writers that lost a race together used to wait exactly as long as each other and collide again in lockstep until they ran out of attempts.

  Packages: `@tessellog/driver-aws`.

- The conformance suites check more: later sequenced entries survive repeated garbage collection, a restarted driver resumes collecting from where it stopped, a renewed lease lasts its full duration, and refusals must be real `Error`s rather than any rejection. A driver that passed before may now fail if it rejects with something other than an `Error` or renews its lease incorrectly.

  Packages: `@tessellog/driver-conformance`.

- A writer restarted in a container usually has the same process ID and host name as the one that crashed, so it found its own process ID in the lock, decided the holder was alive, and refused to start. A lock naming this process is now treated as stale unless this process actually holds it. A second driver opened in the same process is still refused.

  Packages: `@tessellog/driver-posix`.

- The POSIX driver reports a new tree size only once `.state/tree` is on disk. Before, it reported the size while the file was still being written, and kept reporting it if the write failed, so the appender could sign a checkpoint for a tree a restart wouldn't find, and the log then refused to start ("the tree … is behind the published checkpoint").

  Packages: `@tessellog/driver-posix`.

- `add` resolves sooner on the POSIX driver: a batch and the next-index mark are now written and flushed side by side, and the mark is only made visible once the batch is safely on disk. On the benchmark machine a quiet log's `add` went from 21 ms to 16 ms.

  Packages: `@tessellog/driver-posix`.

- `serveNode` answers 400 to a request it can't turn into a fetch `Request`, such as the `TRACE` method or a target like `//`. Before, building the request threw outside the error handling and the uncaught exception stopped `tessellog serve`, `tessellog witness` or any other server built on `serveNode`.

  Packages: `@tessellog/http`.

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
