# @tessellog/core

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

## 0.9.0

No changes in this release.

## 0.8.0

No changes in this release.

## 0.7.0

No changes in this release.

## 0.6.0

### Minor Changes

- 7539255: Node.js 24 is now the minimum (`engines: >=24`). Node.js 22 reaches end of life on 30 April 2027, and CI now tests on Node.js 24 and 26. Browsers and Cloudflare Workers are unaffected.
- 0dc5981: Simpler integration.
  
  - `createLogClient` takes the log's origin from its verifier key when `origin` is left out.
  - `verifyEntry({ entry, index })` checks the latest checkpoint and proves an entry in one call.
  - `trustStore` remembers the last checkpoint a client trusted, and refuses any checkpoint that rewrites its history. `createMemoryCheckpointStore` keeps it in memory, and `createFileCheckpointStore` (from `@tessellog/client/node`) in a file.
  - `signerFromKey` and `verifierFromKey` load keys from configuration, ignoring surrounding whitespace, and throw a `RangeError` for an unusable key.

### Patch Changes

- 0dc5981: Errors from `parseSignerKey` and `parseCosignerKey` no longer repeat a malformed private key, so they are safe to log. They now say `malformed signer key`.

## 0.5.0

### Minor Changes

- 98e0e4d: ML-DSA-44 witness cosignatures (C2SP tlog-cosignature v1.1.0, key type `0x06`), which C2SP recommends for new witnesses. `parseCosignerKey` and `parseCosignerVerifierKey` accept ML-DSA-44 keys in Go's format as well as Ed25519, so witnesses, `tlog-policy` files, clients and `verifyTlogProof` support post-quantum witnesses with no other change. `generateCosignerKey({ name, algorithm: "ml-dsa-44" | "ed25519" })` makes a witness key pair. A cosigner key of an unknown type is now refused with "is not an Ed25519 (0x04) or ML-DSA-44 (0x06) cosignature key". `@tessellog/core` now depends on `@noble/post-quantum`.

## 0.4.0

### Minor Changes

- b4266cc: Experimental: offline proofs in the C2SP `tlog-proof` format. `formatTlogProof` and `parseTlogProof` write and read them, and `verifyTlogProof` checks one against a leaf hash, the log's key and an optional witness policy. It returns `verified`, `failed` (something is proven wrong) or `incomplete` (the witness policy is not met). `LogClient.tlogProof({ index, extra? })` makes one from the latest checkpoint. The spec is still a draft, so these APIs may change in a minor release until it is tagged.

## 0.3.0

### Minor Changes

- 5c8e2ce: The appender submits checkpoints only to the witnesses its policy's quorum refers to. Before, it also contacted witnesses the policy listed but the quorum never used, including every listed witness under `quorum none`. `@tessellog/core` exports the new `quorumWitnesses(policy)`.
- bf11d57: `parseVerifierKey`, `parseCosignerVerifierKey` and `cosignatureVerifierKeyFrom` refuse an Ed25519 public key of small order or with a non-canonical encoding. Under such a key some signatures verify over any message. Verification already refused those signatures; the key is now refused when it is parsed, with an error that names it.

### Patch Changes

- 53cd47c: Each package's npm page now links to the documentation site, and its README links to the guides and its API reference.
- 62c2488: Depend on `@noble/curves` and `@noble/hashes` 2.x.
- 6f82284: RFC 6962 tree-head verifiers return false for a signature whose DER does not parse, instead of throwing. Before, a log could make `openNote` reject with `tlv.decode: wrong tlv` by serving such a signature.
- fc8c6ec: RFC 6962 tree-head verifiers refuse a signature whose timestamp is beyond the largest int64 (2^63 − 1 milliseconds).

## 0.2.0

### Minor Changes

- 1e70018: `entries()` verifies whole entry bundles at once instead of one proof per entry: about 100× faster on 1,000-entry ranges and 190× on a full 50,000-entry scan. It now also refuses a bundle with missing or extra entries (previously a bundle missing its last entries ended the stream early without an error), and tampering anywhere in a bundle the range touches, even outside the range. `core` adds `rootFromTilesAndLeaves`, and inclusion proofs from tiles copy less.

## 0.1.2

No changes in this release.

## 0.1.1

No changes in this release.

## 0.1.0

### Minor Changes

- 3d9ecf7: First release of tessellog, a TypeScript port of Tessera: tile-based transparency logs (C2SP tlog-tiles, tlog-checkpoint, signed-note), with witnessing, antispam, migration, static CT, and POSIX, AWS and Cloudflare drivers.
