# @tessellog/core

## 0.14.0

### Minor Changes

- 695138c: `decodeBase64` returns a `Result`, like every other decoder, instead of `undefined` for text that isn't canonical base64. `cosignatureVerifierKeyFrom` is renamed `cosignatureVerifierKey`, to match `ed25519VerifierKey` and `rfc6962VerifierKey`.
- 1997bf6: Experimental features, which follow standards that are still drafts, are now imported from `/experimental` paths (ADR 18): offline proofs and subtree proofs and keys from `@tessellog/core/experimental`, mirrors from `@tessellog/witness/experimental`, `@tessellog/driver-posix/experimental` and `@tessellog/driver-conformance/experimental`, audit evidence from `@tessellog/audit-trail/experimental`, and the release library from `@tessellog/cli/experimental`. `AuditEvent` is no longer exported. The API reference now documents audit-trail's `/node` and `/strands` as well. See UPGRADING.md for each name.
- 496c88a: Helpers that tessellog's packages share with each other have moved out of the main entry points into `@tessellog/core/internal` and `@tessellog/appender/internal`, which make no promise between releases (ADR 18). `partialBundlesPrefix`, `partialTilesPrefix` and `sameKey` are removed. The object-store contracts, `LeaseLostError` and `createMemoryCoordinator` are exported only from `@tessellog/driver-object-store`, and `BundleAddress` only from `@tessellog/core`. audit-trail's sealing steps and the CLI's `runCli` are no longer exported. See UPGRADING.md for each name.
- 45a771b: The POSIX log, antispam, witness and mirror stores record their format (ADR 19). Opening a store writes `tessellog <kind> format 1` to `.state/format`, or to `format` for the other stores, the first time, and refuses a store marked with a format newer than this release reads, or with a marker it can't read.
- a4a09eb: Subtree signing leaves the stable types (ADR 18). `NoteSigner` and `NoteVerifier` no longer have the optional `signSubtree` and `verifySubtree`, and `CosignedSubtree` moves to `@tessellog/core/experimental`; subtree keys come from `parseSubtreeCosignerKey` and `parseSubtreeVerifierKey`. `createWitness` answers only `add-checkpoint`: `createSubtreeSigner` in `@tessellog/witness/experimental` serves `sign-subtree`, and `createSubtreeSigningClient` replaces `WitnessClient.signSubtree`. `tessellog witness` still signs subtrees with an ML-DSA-44 key.

### Patch Changes

- 3ee144c: Types that public functions take or return are now exported, so the API reference can show them: `Hashes` from core, `PeerOptions` (the options of `createWitnessClient` and `createMirrorClient`) from witness, `KmsSignerOptions` from signer-aws-kms, and `R2PutOptionsLike` from driver-cloudflare.

## 0.13.2

No changes in this release.

## 0.13.1

No changes in this release.

## 0.13.0

### Minor Changes

- 6d0f4c2: Core exports `bundleWidth(index, size)`, the width of entry bundle `index` in a tree of `size` entries. The appender's follower, migration and mirroring, the client's streaming and core's own tile reading all use it instead of their own copies of the rule. `LeaseLostError` no longer takes a message, since its message never varied.
- 4524a57: `openCheckpoint` also returns `signedNote`, the signed checkpoint exactly as it was given. The client's trust store saves that, so the stored checkpoint matches what the log served byte for byte, even when an unknown witness's signature line comes before the log's. The file trust store takes over a crashed process's lock through a claim file and re-checks the lock before deleting it, so two processes can no longer both take it over and both save. A store whose folder doesn't exist now fails with `cannot lock the trust store PATH: ENOENT …` at once, instead of blaming another process after a second.
- 0f24c6a: Core exports `witnessPolicyProblem({ signatures, policy, logKey })`, which says why a checkpoint's cosignatures don't satisfy a witness policy, or returns `undefined` when they do. `verifyTlogProof` and the client's checkpoint check both use it, so their messages can't drift apart.
- 238769f: Core exports `success(value)` and `failure(error)`, which build a `Result`. The other packages use them instead of writing result objects by hand.
- 02e625e: `partialBundlesPrefix`, `partialPathsOf` and `partialPrefixesOf` now require the entries path, so a driver with its own layout can't fall back to tlog-tiles paths by leaving it out. Pass `entriesPath` for the standard layout.
- 0c00692: `verifyGrowth` and `verifyGrowthFromTiles` (core) check that one tree head grew from another, including that an empty tree has the empty root. The client, the appender, the witness and `checkLogInvariants` all use them. The client, the appender and `checkLogInvariants` used to accept an empty checkpoint with any root.

### Patch Changes

- 061cb7b: `inclusionProofFromTiles` refuses a negative leaf index instead of returning leaf 0's proof. `rfc6962VerifierKey` refuses a public key that isn't a P-256 SubjectPublicKeyInfo, such as the bare 65-byte point, so it can no longer format a verifier key that every reader rejects. `formatTlogProof` refuses more than 63 hashes, which `parseTlogProof` would refuse. An ML-DSA-44 cosigner whose name is over 255 bytes now fails with `the cosigner name NAME is over 255 bytes` from both `sign` and `signSubtree`, instead of blaming the log's name or the checkpoint.
- 5e7106f: Inclusion and consistency proofs, from leaves and from tiles, are now built by the subtree consistency proof code, of which they are special cases. The proofs are unchanged.

## 0.12.0

### Minor Changes

- 96173b4: ML-DSA-44 subtree cosignatures (c2sp.org/tlog-cosignature): `parseSubtreeCosignerKey` returns a cosigner that can also `signSubtree`, and `parseSubtreeVerifierKey` a verifier with `verifySubtree`. A subtree cosignature covers a log's subtree `[start, end)` and its hash, with a zero timestamp; it is the raw ML-DSA-44 signature a witness's `sign-subtree` endpoint returns. Both refuse Ed25519 keys, which can't sign subtrees. Go's subtree cosignatures (transparency-dev/formats) verify.
- b8aae22: Subtree consistency proofs (experimental), from draft-ietf-plants-merkle-tree-certs §4: `isValidSubtree`, `subtreeConsistencyProof` (from leaves), `subtreeConsistencyProofFromTiles` and `verifySubtreeConsistency`. A subtree consistency proof shows that a tree contains the subtree `[start, end)`; tlog-mirror and witness subtree signing use them. They build the same proofs as Go's `filippo.io/torchwood` for every valid subtree of trees up to 130 leaves. The draft may change, so these may change in a minor release.
- 598f087: `createMirror` (experimental) runs a C2SP tlog-mirror. It takes a log's checkpoints through `add-checkpoint` without cosigning them, takes the entries through `add-entries` in 256-aligned packages, checking each package's subtree consistency proof before storing it, and cosigns a checkpoint only once its stored tiles reproduce the checkpoint's root. It answers 202 after a partial upload and 409 with where to resume, with a ticket that lets a client finish an upload after the pending checkpoint moves on, accepts gzip-compressed uploads, never moves its checkpoint back, and serves its copy of each log through tlog-tiles under the SHA-256 of the origin. `createMirrorClient` pushes a log to a mirror, resuming from its 409 and 202 replies, and the appender's `mirroring` option pushes every published checkpoint and its entries to a list of mirrors. `tessellog mirror` runs a mirror, and `tessellog serve --mirror "KEY URL"` pushes to one. `createMemoryMirrorStore` holds a mirror in memory, `openPosixMirrorStore` (driver-posix) keeps it in a directory laid out as the mirror serves it, and `describeMirrorStore` (driver-conformance) checks any `MirrorStore`. In core, `parseTilePath` reads a canonical tile or entry bundle path.
- b648be5: The witness serves tlog-witness's optional `sign-subtree` endpoint when one of its cosigners has an ML-DSA-44 key, and answers 501 otherwise. It signs a subtree `[start, end)` of a checkpoint it has cosigned, once the subtree consistency proof checks out, answering 400, 403, 404 or 422 as the spec orders. The witness client gains `signSubtree`, which returns the subtree cosignature only once it verifies. In core, `NoteSigner` gains an optional `signSubtree` and `NoteVerifier` an optional `verifySubtree`; ML-DSA-44 keys have both, and an ML-DSA-44 signer now carries its `verifier`. Interop runs both ways against transparency-dev/witness.

### Patch Changes

- e885c33: Ed25519 verifier keys with a torsion component (mixed order) are refused when they are parsed, as small-order keys already were, and a signature whose R has a torsion component no longer verifies. Before, tessellog's cofactored check accepted such a signature, made by the key's owner, which Go's `crypto/ed25519` and OpenSSL refuse; now it gives the same answer as Go on every key it accepts. No honest key or signature is affected. The refusal message now reads "it has small order, a torsion component or a non-canonical encoding".

## 0.11.0

### Minor Changes

- c3a8dcd: `equalBytes(a, b)` compares two byte arrays, and `fromHex(hex)` decodes lowercase hex into bytes, returning a `Result`. The client, the appender's `sameContent` and core's proof checks use `equalBytes`, and `tessellog proof verify --leaf-hash` uses `fromHex`.
- 3f97686: The HTTP fetcher gives up on a request after `timeout` (30 seconds by default) and refuses a tile larger than 8 KiB, a checkpoint larger than 1 MiB and an entry bundle larger than `maxResponseBytes` (64 MiB by default), so a slow or hostile log can't hang a verifier or exhaust its memory. Core exports `readCapped`, the capped stream reader the fetcher, the HTTP handler and the witness now share.
- 3230477: `createKmsRFC6962Signer` signs static-CT checkpoints with an ECDSA P-256 key held in AWS KMS (key spec `ECC_NIST_P256`), refusing other key types, key-agreement keys and log names a verifier key would spell differently, and checking every signature KMS returns. Core exports `createRFC6962SignerFrom`, which builds an RFC 6962 signer around any function that signs the tree-head input; `createRFC6962Signer` now uses it.
- 19a2bdb: Entry bundles and sequenced batches are decoded without recursion, so a batch of very many entries no longer overflows the stack and leaves a log unable to restart. Core exports `splitLengthPrefixed`, the one decoder they now share.
- b9d4a01: `noteText(note)` gives the text a signed note's signatures cover, split at the last blank line as `openNote` does. The witness client and the client's trust store use it, and the witness cosigns the text it has just verified rather than slicing the request again.
- 9590c57: Errors thrown or rejected with something other than an `Error`, such as a custom `fetch` rejecting with a string, are now reported by what they were rather than as "undefined"; core exports `messageOf`. `openSealedEvent` and `auditEvidence` try every key given for an actor, so evidence signed after a key rotation verifies when the auditor holds both keys.
- 61ae5b4: New package `@tessellog/signer-aws-kms`: `createKmsSigner` signs checkpoints with an Ed25519 key held in AWS KMS (key spec `ECC_NIST_EDWARDS25519`), so the log's private key never reaches the writer. It refuses keys of any other type and checks every signature KMS returns. Core exports `ed25519VerifierKey`, which formats a verifier key from a name and a raw Ed25519 public key.
- ffd9f46: The appender trusts the stored checkpoint only if this log's key signed it. Before, it parsed the checkpoint without checking the signature, so someone who could write the storage but didn't have the key could replace it with an unsigned checkpoint for the empty tree, or a forged one, and turn off the check that stops the log signing a different history. **Breaking:** `NoteSigner` gains an optional `verifier`, which the signers made from keys (`parseSignerKey`, `signerFromKey`, `createRFC6962Signer`, `createRFC6962SignerFrom`) and both KMS signers carry. `createAppender` takes `logVerifier`, which defaults to `signer.verifier`; a custom signer without one must pass it, and a verifier for another key is refused. A stored checkpoint that this key didn't sign stops publication with "the stored checkpoint isn't signed by this log's key".

### Patch Changes

- 0544a11: Garbage collection deletes partial entry bundles at the driver's own `entriesPath`, so static-CT data tiles (`tile/data/…`) are collected too. `partialPathsOf`, `partialPrefixesOf` and `partialBundlesPrefix` take an optional entries path. A damaged `.state/gc`, or one ahead of the size being collected, no longer fails with a bare `SyntaxError` or `RangeError`: integrated sequencing state is still cleared, then collection reports the problem and how to fix it. The POSIX antispam store ignores hidden files such as `.DS_Store` in its segments folder and refuses any other file it doesn't recognise.
- 0544a11: `parsePolicy` refuses a second witness whose key has the same name and 32-bit key ID as another witness's, since cosignatures are matched by name and key ID and one cosigner could otherwise count for both. Two such keys can be found in seconds.
- e6bc556: `parsePolicy` no longer throws, or returns something that isn't a result, for a line whose keyword names an object property such as `valueOf` or `__proto__`. It reports `unknown keyword` like any other word. Found by the new property-based tests of every untrusted parser.
- 3c5cf53: `parseTlogProof` no longer reads hash lines by recursion, so a very long proof returns a failure instead of overflowing the stack, and it refuses more than 63 hashes, the most a proof for an index below 2^63 can need.
- ff5de09: `verifyInclusion` and `verifyConsistency` refuse negative indices and sizes, and proof hashes that aren't 32 bytes. `auditEvidence` reports a gap in a session's numbering as a range ("missing events 5 to 9") found by sorting, instead of counting through every number up to the highest: forged evidence with an event numbered in the billions used to run the auditor out of memory.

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
