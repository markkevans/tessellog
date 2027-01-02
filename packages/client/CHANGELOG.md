# @tessellog/client

## 0.14.0

### Minor Changes

- 6978996: `LogClient.checkLog()` checks a whole log, like Tessera's `fsck`. After the checks `latestCheckpoint` makes, it reads every entry bundle in order, rebuilds the tree from the entries, and requires every tile the log serves to match the rebuilt one byte for byte, and the rebuilt root to be the checkpoint's. It returns the checkpoint, or names the first file that doesn't match: `tile tile/0/001 does not match entry bundle tile/entries/001`, `tile tile/1/000.p/2 does not match the tiles below it`, a missing tile or bundle, or a bundle with the wrong number of entries. It keeps only the right-hand edge of the tree in memory.
- ace05af: `LogClient.tlogProof` and `tlogProofs` move to `createTlogProofMaker(options)` in `@tessellog/client/experimental`, which takes the same options as `createLogClient` and makes one proof (`make`) or several against one checkpoint (`makeAll`), so nothing experimental is left on `LogClient` (ADR 18). `exportSession` takes the maker as `proofs`, and `publishRelease` takes it as `proofs` alongside `client`.

### Patch Changes

- Updated dependencies [695138c]
- Updated dependencies [3ee144c]
- Updated dependencies [1997bf6]
- Updated dependencies [496c88a]
- Updated dependencies [45a771b]
- Updated dependencies [a4a09eb]
  - @tessellog/core@0.14.0

## 0.13.2

### Patch Changes

- @tessellog/core@0.13.2

## 0.13.1

### Patch Changes

- @tessellog/core@0.13.1

## 0.13.0

### Minor Changes

- 6d9c23c: A monitor's `Poll` says whether the log served a checkpoint older than the one it trusts: `stale: true`, with the `served` checkpoint, or `stale: false`. `tessellog monitor` prints a warning when it is stale, so a log or mirror that has stopped growing or gone back is visible.

### Patch Changes

- 6d0f4c2: Core exports `bundleWidth(index, size)`, the width of entry bundle `index` in a tree of `size` entries. The appender's follower, migration and mirroring, the client's streaming and core's own tile reading all use it instead of their own copies of the rule. `LeaseLostError` no longer takes a message, since its message never varied.
- 4524a57: `openCheckpoint` also returns `signedNote`, the signed checkpoint exactly as it was given. The client's trust store saves that, so the stored checkpoint matches what the log served byte for byte, even when an unknown witness's signature line comes before the log's. The file trust store takes over a crashed process's lock through a claim file and re-checks the lock before deleting it, so two processes can no longer both take it over and both save. A store whose folder doesn't exist now fails with `cannot lock the trust store PATH: ENOENT …` at once, instead of blaming another process after a second.
- 0f24c6a: Core exports `witnessPolicyProblem({ signatures, policy, logKey })`, which says why a checkpoint's cosignatures don't satisfy a witness policy, or returns `undefined` when they do. `verifyTlogProof` and the client's checkpoint check both use it, so their messages can't drift apart.
- ddd822d: `verifyEntry`, and so `tessellog verify`, now says what a failed inclusion check means: "the entry is not the one at index N", followed by the detail.
- 0c00692: `verifyGrowth` and `verifyGrowthFromTiles` (core) check that one tree head grew from another, including that an empty tree has the empty root. The client, the appender, the witness and `checkLogInvariants` all use them. The client, the appender and `checkLogInvariants` used to accept an empty checkpoint with any root.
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

### Patch Changes

- Updated dependencies [96173b4]
- Updated dependencies [b8aae22]
- Updated dependencies [598f087]
- Updated dependencies [e885c33]
- Updated dependencies [b648be5]
  - @tessellog/core@0.12.0

## 0.11.0

### Minor Changes

- 3f97686: The HTTP fetcher gives up on a request after `timeout` (30 seconds by default) and refuses a tile larger than 8 KiB, a checkpoint larger than 1 MiB and an entry bundle larger than `maxResponseBytes` (64 MiB by default), so a slow or hostile log can't hang a verifier or exhaust its memory. Core exports `readCapped`, the capped stream reader the fetcher, the HTTP handler and the witness now share.
- 2ff307d: The trust store keeps the checkpoint exactly as the log signed it, so if the log later rewrites its history you hold signed evidence. **Breaking for custom stores:** `CheckpointStore` now loads and saves the signed checkpoint as text (`load(): Promise<string | undefined>`, `save(signedCheckpoint: string)`), and `createMemoryCheckpointStore` takes text. A state file written by an older version, which holds only the checkpoint's text, is still read and is replaced with the signed checkpoint on the next save.
- b574018: The trust store can no longer move backwards when checks run at the same time. Two checks sharing a store used to save in the order they finished, so a slower one could put an older checkpoint back, after which a fork of that older point was accepted. **Breaking for custom stores:** `CheckpointStore.save(signedCheckpoint, replaces)` must write only if the store still holds `replaces`, and return whether it did. When the store has changed, the client checks again against what it holds now and doesn't save an older checkpoint over a newer one; a monitor reports the change. `createFileCheckpointStore` takes a lock file, `<path>.lock`, so two processes can share one `--state` file, and treats a lock older than 30 seconds as left by a crash.

### Patch Changes

- c3a8dcd: `equalBytes(a, b)` compares two byte arrays, and `fromHex(hex)` decodes lowercase hex into bytes, returning a `Result`. The client, the appender's `sameContent` and core's proof checks use `equalBytes`, and `tessellog proof verify --leaf-hash` uses `fromHex`.
- e281612: HTTP hardening from an external review. The HTTP fetcher and the witness client refuse redirects (`redirect: "error"`), so a log or witness can't send a monitor or an appender's next request to another host; a redirect is reported against the configured URL, without its body. `serveNode` answers 500 when a handler fails before its headers are sent, and drops the connection if the failure comes later, instead of leaving the request hanging. The witness handler returns a fixed "internal error" 500 when its store fails, and reports the error to `onError`. The log handler answers `HEAD` with no body and the `content-length` that `GET` would send.
- b9d4a01: `noteText(note)` gives the text a signed note's signatures cover, split at the last blank line as `openNote` does. The witness client and the client's trust store use it, and the witness cosigns the text it has just verified rather than slicing the request again.
- 9590c57: Errors thrown or rejected with something other than an `Error`, such as a custom `fetch` rejecting with a string, are now reported by what they were rather than as "undefined"; core exports `messageOf`. `openSealedEvent` and `auditEvidence` try every key given for an actor, so evidence signed after a key rotation verifies when the auditor holds both keys.
- 0544a11: `encodeTileLeaf` and `merkleTreeLeafHash` throw `RangeError` for a timestamp outside 64 bits, an issuer key hash that isn't 32 bytes, and a certificate, precertificate or fingerprint chain too long for its length prefix, instead of wrapping them. The static-CT layout refuses an empty certificate or precertificate at `add`. `proveInclusion` returns a failed result for an entry the layout can't hash, instead of rejecting.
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
