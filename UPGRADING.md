# Upgrading

What to change when you upgrade, one section per release that needs it. Each section also heads that release's notes. The [changelog](./CHANGELOG.md) lists every change.

## 0.14.0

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

## 0.13.0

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
