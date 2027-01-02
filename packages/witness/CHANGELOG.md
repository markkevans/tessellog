# @tessellog/witness

## 0.14.0

### Minor Changes

- 1997bf6: Experimental features, which follow standards that are still drafts, are now imported from `/experimental` paths (ADR 18): offline proofs and subtree proofs and keys from `@tessellog/core/experimental`, mirrors from `@tessellog/witness/experimental`, `@tessellog/driver-posix/experimental` and `@tessellog/driver-conformance/experimental`, audit evidence from `@tessellog/audit-trail/experimental`, and the release library from `@tessellog/cli/experimental`. `AuditEvent` is no longer exported. The API reference now documents audit-trail's `/node` and `/strands` as well. See UPGRADING.md for each name.
- 0c8ce5f: Mirroring leaves the appender (ADR 18). The appender gains a stable `onPublished(publication)` option, called with each published checkpoint's bytes and size once they are stored, and loses its `mirroring` option. `startMirroring({ mirrors, files, fetch?, onError? })` in `@tessellog/witness/experimental` pushes to tlog-mirrors, fed by `onPublished` and reading from the driver. The appender now refuses options it doesn't know instead of ignoring them. `tessellog serve --mirror` behaves as before.
- a4a09eb: Subtree signing leaves the stable types (ADR 18). `NoteSigner` and `NoteVerifier` no longer have the optional `signSubtree` and `verifySubtree`, and `CosignedSubtree` moves to `@tessellog/core/experimental`; subtree keys come from `parseSubtreeCosignerKey` and `parseSubtreeVerifierKey`. `createWitness` answers only `add-checkpoint`: `createSubtreeSigner` in `@tessellog/witness/experimental` serves `sign-subtree`, and `createSubtreeSigningClient` replaces `WitnessClient.signSubtree`. `tessellog witness` still signs subtrees with an ML-DSA-44 key.

### Patch Changes

- 3ee144c: Types that public functions take or return are now exported, so the API reference can show them: `Hashes` from core, `PeerOptions` (the options of `createWitnessClient` and `createMirrorClient`) from witness, `KmsSignerOptions` from signer-aws-kms, and `R2PutOptionsLike` from driver-cloudflare.
- Updated dependencies [695138c]
- Updated dependencies [3ee144c]
- Updated dependencies [1997bf6]
- Updated dependencies [496c88a]
- Updated dependencies [45a771b]
- Updated dependencies [a4a09eb]
  - @tessellog/core@0.14.0

## 0.13.2

### Patch Changes

- 227fd79: The mirror client stops when a mirror reports a next entry beyond the checkpoint it is pushing, with `mirror NAME reported next entry N, beyond the checkpoint's SIZE entries`. It used to count any larger next entry as progress, so a faulty or hostile mirror could keep it sending requests forever.
- @tessellog/core@0.13.2

## 0.13.1

### Patch Changes

- ebedf96: The mirror works out each entry package of an upload as it reads it, and the mirror client only the packages it sends, instead of listing every package in the upload's range first. A short request against a large pending checkpoint used to cost the mirror memory in proportion to the range (about 400 MB for a billion entries), and a range of 2^40 entries failed with a 500.
- @tessellog/core@0.13.1

## 0.13.0

### Patch Changes

- 0c00692: `verifyGrowth` and `verifyGrowthFromTiles` (core) check that one tree head grew from another, including that an empty tree has the empty root. The client, the appender, the witness and `checkLogInvariants` all use them. The client, the appender and `checkLogInvariants` used to accept an empty checkpoint with any root.
- 0d6de06: The witness and mirror share one request-size cap, one guard that reports a failure and answers 500, one add-checkpoint request body, one check of a peer's cosignature and one split of an upload into 256-entry packages, instead of a copy each. The mirror uses core's tile width, hash size and entry bundle encoding.
- Updated dependencies [6d0f4c2]
- Updated dependencies [4524a57]
- Updated dependencies [0f24c6a]
- Updated dependencies [061cb7b]
- Updated dependencies [5e7106f]
- Updated dependencies [238769f]
- Updated dependencies [02e625e]
- Updated dependencies [0c00692]
  - @tessellog/core@0.13.0

## 0.12.0

### Minor Changes

- 598f087: `createMirror` (experimental) runs a C2SP tlog-mirror. It takes a log's checkpoints through `add-checkpoint` without cosigning them, takes the entries through `add-entries` in 256-aligned packages, checking each package's subtree consistency proof before storing it, and cosigns a checkpoint only once its stored tiles reproduce the checkpoint's root. It answers 202 after a partial upload and 409 with where to resume, with a ticket that lets a client finish an upload after the pending checkpoint moves on, accepts gzip-compressed uploads, never moves its checkpoint back, and serves its copy of each log through tlog-tiles under the SHA-256 of the origin. `createMirrorClient` pushes a log to a mirror, resuming from its 409 and 202 replies, and the appender's `mirroring` option pushes every published checkpoint and its entries to a list of mirrors. `tessellog mirror` runs a mirror, and `tessellog serve --mirror "KEY URL"` pushes to one. `createMemoryMirrorStore` holds a mirror in memory, `openPosixMirrorStore` (driver-posix) keeps it in a directory laid out as the mirror serves it, and `describeMirrorStore` (driver-conformance) checks any `MirrorStore`. In core, `parseTilePath` reads a canonical tile or entry bundle path.
- b648be5: The witness serves tlog-witness's optional `sign-subtree` endpoint when one of its cosigners has an ML-DSA-44 key, and answers 501 otherwise. It signs a subtree `[start, end)` of a checkpoint it has cosigned, once the subtree consistency proof checks out, answering 400, 403, 404 or 422 as the spec orders. The witness client gains `signSubtree`, which returns the subtree cosignature only once it verifies. In core, `NoteSigner` gains an optional `signSubtree` and `NoteVerifier` an optional `verifySubtree`; ML-DSA-44 keys have both, and an ML-DSA-44 signer now carries its `verifier`. Interop runs both ways against transparency-dev/witness.

### Patch Changes

- Updated dependencies [96173b4]
- Updated dependencies [b8aae22]
- Updated dependencies [598f087]
- Updated dependencies [e885c33]
- Updated dependencies [b648be5]
  - @tessellog/core@0.12.0

## 0.11.0

### Minor Changes

- 78d89c7: The witness refuses a request body larger than `maxRequestBytes` (1 MiB by default) with 413, without reading it all. The witness client refuses a reply larger than `maxReplyBytes` (256 KiB by default) and takes an abort signal; the appender uses it so a witness that doesn't answer within the timeout has its request cancelled, not just ignored.

### Patch Changes

- 3f97686: The HTTP fetcher gives up on a request after `timeout` (30 seconds by default) and refuses a tile larger than 8 KiB, a checkpoint larger than 1 MiB and an entry bundle larger than `maxResponseBytes` (64 MiB by default), so a slow or hostile log can't hang a verifier or exhaust its memory. Core exports `readCapped`, the capped stream reader the fetcher, the HTTP handler and the witness now share.
- e281612: HTTP hardening from an external review. The HTTP fetcher and the witness client refuse redirects (`redirect: "error"`), so a log or witness can't send a monitor or an appender's next request to another host; a redirect is reported against the configured URL, without its body. `serveNode` answers 500 when a handler fails before its headers are sent, and drops the connection if the failure comes later, instead of leaving the request hanging. The witness handler returns a fixed "internal error" 500 when its store fails, and reports the error to `onError`. The log handler answers `HEAD` with no body and the `content-length` that `GET` would send.
- b9d4a01: `noteText(note)` gives the text a signed note's signatures cover, split at the last blank line as `openNote` does. The witness client and the client's trust store use it, and the witness cosigns the text it has just verified rather than slicing the request again.
- 9590c57: Errors thrown or rejected with something other than an `Error`, such as a custom `fetch` rejecting with a string, are now reported by what they were rather than as "undefined"; core exports `messageOf`. `openSealedEvent` and `auditEvidence` try every key given for an actor, so evidence signed after a key rotation verifies when the auditor holds both keys.
- Updated dependencies [c3a8dcd]
- Updated dependencies [3f97686]
- Updated dependencies [0544a11]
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
  - @tessellog/core@0.11.0

## 0.10.0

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

- 7539255: Node.js 24 is now the minimum (`engines: >=24`). Node.js 22 reaches end of life on 30 April 2027, and CI now tests on Node.js 24 and 26. Browsers and Cloudflare Workers are unaffected.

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

### Patch Changes

- Updated dependencies [b4266cc]
  - @tessellog/core@0.4.0

## 0.3.0

### Minor Changes

- 6fcbf91: When the witness cannot cosign, it answers 500 with the fixed body `internal error` and passes the cause to the new `onError` option (default `console.error`). Before, the 500 body carried the internal signer error.

### Patch Changes

- 53cd47c: Each package's npm page now links to the documentation site, and its README links to the guides and its API reference.
- 6f82284: The witness client reports a 409 whose body is not a decimal size as a failure, instead of throwing on `banana` or retrying from a negative or empty size.
- Updated dependencies [53cd47c]
- Updated dependencies [62c2488]
- Updated dependencies [5c8e2ce]
- Updated dependencies [bf11d57]
- Updated dependencies [6f82284]
- Updated dependencies [fc8c6ec]
  - @tessellog/core@0.3.0

## 0.2.0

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
