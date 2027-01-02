# @tessellog/cli

## 0.14.0

### Minor Changes

- 1997bf6: Experimental features, which follow standards that are still drafts, are now imported from `/experimental` paths (ADR 18): offline proofs and subtree proofs and keys from `@tessellog/core/experimental`, mirrors from `@tessellog/witness/experimental`, `@tessellog/driver-posix/experimental` and `@tessellog/driver-conformance/experimental`, audit evidence from `@tessellog/audit-trail/experimental`, and the release library from `@tessellog/cli/experimental`. `AuditEvent` is no longer exported. The API reference now documents audit-trail's `/node` and `/strands` as well. See UPGRADING.md for each name.
- c2c904e: `tessellog fsck (--url URL | --dir DIR) --log-key KEY` checks a whole log: it rebuilds every hash tile from the entries, compares each with the tile the log serves, and checks the entries give the checkpoint's root. It takes `--policy`, `--state` and `--origin` as `verify` does, and exits 0 if all is well and 1 if not, naming the first tile or entry bundle that is wrong.
- 496c88a: Helpers that tessellog's packages share with each other have moved out of the main entry points into `@tessellog/core/internal` and `@tessellog/appender/internal`, which make no promise between releases (ADR 18). `partialBundlesPrefix`, `partialTilesPrefix` and `sameKey` are removed. The object-store contracts, `LeaseLostError` and `createMemoryCoordinator` are exported only from `@tessellog/driver-object-store`, and `BundleAddress` only from `@tessellog/core`. audit-trail's sealing steps and the CLI's `runCli` are no longer exported. See UPGRADING.md for each name.
- 0c8ce5f: Mirroring leaves the appender (ADR 18). The appender gains a stable `onPublished(publication)` option, called with each published checkpoint's bytes and size once they are stored, and loses its `mirroring` option. `startMirroring({ mirrors, files, fetch?, onError? })` in `@tessellog/witness/experimental` pushes to tlog-mirrors, fed by `onPublished` and reading from the driver. The appender now refuses options it doesn't know instead of ignoring them. `tessellog serve --mirror` behaves as before.
- a4a09eb: Subtree signing leaves the stable types (ADR 18). `NoteSigner` and `NoteVerifier` no longer have the optional `signSubtree` and `verifySubtree`, and `CosignedSubtree` moves to `@tessellog/core/experimental`; subtree keys come from `parseSubtreeCosignerKey` and `parseSubtreeVerifierKey`. `createWitness` answers only `add-checkpoint`: `createSubtreeSigner` in `@tessellog/witness/experimental` serves `sign-subtree`, and `createSubtreeSigningClient` replaces `WitnessClient.signSubtree`. `tessellog witness` still signs subtrees with an ML-DSA-44 key.
- ace05af: `LogClient.tlogProof` and `tlogProofs` move to `createTlogProofMaker(options)` in `@tessellog/client/experimental`, which takes the same options as `createLogClient` and makes one proof (`make`) or several against one checkpoint (`makeAll`), so nothing experimental is left on `LogClient` (ADR 18). `exportSession` takes the maker as `proofs`, and `publishRelease` takes it as `proofs` alongside `client`.

### Patch Changes

- Updated dependencies [695138c]
- Updated dependencies [9500534]
- Updated dependencies [6978996]
- Updated dependencies [3ee144c]
- Updated dependencies [3652e20]
- Updated dependencies [1997bf6]
- Updated dependencies [496c88a]
- Updated dependencies [0c8ce5f]
- Updated dependencies [45a771b]
- Updated dependencies [a4a09eb]
- Updated dependencies [ace05af]
  - @tessellog/core@0.14.0
  - @tessellog/appender@0.14.0
  - @tessellog/client@0.14.0
  - @tessellog/witness@0.14.0
  - @tessellog/audit-trail@0.14.0
  - @tessellog/driver-posix@0.14.0
  - @tessellog/http@0.14.0

## 0.13.2

### Patch Changes

- Updated dependencies [227fd79]
- Updated dependencies [11648a2]
  - @tessellog/witness@0.13.2
  - @tessellog/driver-posix@0.13.2
  - @tessellog/appender@0.13.2
  - @tessellog/client@0.13.2
  - @tessellog/http@0.13.2
  - @tessellog/audit-trail@0.13.2
  - @tessellog/core@0.13.2

## 0.13.1

### Patch Changes

- Updated dependencies [ebedf96]
  - @tessellog/witness@0.13.1
  - @tessellog/appender@0.13.1
  - @tessellog/client@0.13.1
  - @tessellog/driver-posix@0.13.1
  - @tessellog/http@0.13.1
  - @tessellog/audit-trail@0.13.1
  - @tessellog/core@0.13.1

## 0.13.0

### Minor Changes

- 70256c4: `publishRelease` takes the log's `logVerifier` (and optionally `origin` and `witnessPolicy`) and returns a `PublishOutcome`: `published` (with the release), `failed` or `incomplete`. It succeeds only when the proof it returns verifies the manifest it just signed, as `verifyDownload` checks it. A release beyond the log's latest checkpoint, as after a 202 reply, or a proof that doesn't meet the witness policy, is incomplete, and `tessellog release publish` then exits 2. A log could make it return a proof for another entry, or from a checkpoint it had not checked.

### Patch Changes

- ca0303a: `keygen` writes the public key first and removes it if the private key can't be written, so a failed run never leaves a private key whose public half was not saved. `witness` sends the witness's background errors, such as storage it can't write, to its error output with the `error:` prefix, as `serve` and `mirror` do. Millisecond options such as `--interval-ms` and `--checkpoint-interval-ms` refuse values above 2147483647, which Node's timers would turn into 1 ms.
- 51d7c66: `serve`, `witness`, `mirror` and `append` release what they opened when they fail. `serve` on a port already in use used to keep running in the background, holding the log's lock and publishing checkpoints, and `witness` and `mirror` kept their stores locked; `append` with a file too large to add left its appender running, and the files it had already added unpublished.
- 2358fe3: `serve`, `witness` and `mirror` report a background error as `error: <message>`, without the error's class name in front (`error: Error: …` before).
- ddd822d: `verifyEntry`, and so `tessellog verify`, now says what a failed inclusion check means: "the entry is not the one at index N", followed by the detail.
- 6d9c23c: A monitor's `Poll` says whether the log served a checkpoint older than the one it trusts: `stale: true`, with the `served` checkpoint, or `stale: false`. `tessellog monitor` prints a warning when it is stale, so a log or mirror that has stopped growing or gone back is visible.
- Updated dependencies [0d9bd23]
- Updated dependencies [1016d27]
- Updated dependencies [f0749e4]
- Updated dependencies [6d0f4c2]
- Updated dependencies [541c064]
- Updated dependencies [2b2d785]
- Updated dependencies [4524a57]
- Updated dependencies [0f24c6a]
- Updated dependencies [ddd822d]
- Updated dependencies [061cb7b]
- Updated dependencies [5e7106f]
- Updated dependencies [238769f]
- Updated dependencies [02e625e]
- Updated dependencies [d6b45e2]
- Updated dependencies [7d2357c]
- Updated dependencies [6d9c23c]
- Updated dependencies [357916e]
- Updated dependencies [0c00692]
- Updated dependencies [8842a34]
- Updated dependencies [b1806d2]
- Updated dependencies [6b06815]
- Updated dependencies [0d6de06]
  - @tessellog/appender@0.13.0
  - @tessellog/core@0.13.0
  - @tessellog/client@0.13.0
  - @tessellog/audit-trail@0.13.0
  - @tessellog/witness@0.13.0
  - @tessellog/driver-posix@0.13.0
  - @tessellog/http@0.13.0

## 0.12.0

### Minor Changes

- 598f087: `createMirror` (experimental) runs a C2SP tlog-mirror. It takes a log's checkpoints through `add-checkpoint` without cosigning them, takes the entries through `add-entries` in 256-aligned packages, checking each package's subtree consistency proof before storing it, and cosigns a checkpoint only once its stored tiles reproduce the checkpoint's root. It answers 202 after a partial upload and 409 with where to resume, with a ticket that lets a client finish an upload after the pending checkpoint moves on, accepts gzip-compressed uploads, never moves its checkpoint back, and serves its copy of each log through tlog-tiles under the SHA-256 of the origin. `createMirrorClient` pushes a log to a mirror, resuming from its 409 and 202 replies, and the appender's `mirroring` option pushes every published checkpoint and its entries to a list of mirrors. `tessellog mirror` runs a mirror, and `tessellog serve --mirror "KEY URL"` pushes to one. `createMemoryMirrorStore` holds a mirror in memory, `openPosixMirrorStore` (driver-posix) keeps it in a directory laid out as the mirror serves it, and `describeMirrorStore` (driver-conformance) checks any `MirrorStore`. In core, `parseTilePath` reads a canonical tile or entry bundle path.

### Patch Changes

- Updated dependencies [a0a9d8f]
- Updated dependencies [96173b4]
- Updated dependencies [1461ac2]
- Updated dependencies [b8aae22]
- Updated dependencies [598f087]
- Updated dependencies [e885c33]
- Updated dependencies [b648be5]
  - @tessellog/audit-trail@0.12.0
  - @tessellog/core@0.12.0
  - @tessellog/appender@0.12.0
  - @tessellog/driver-posix@0.12.0
  - @tessellog/witness@0.12.0
  - @tessellog/client@0.12.0
  - @tessellog/http@0.12.0

## 0.11.0

### Minor Changes

- 2a01d7e: A release signed with a stolen key under another project name was accepted by `release verify` and missed by `release watch --project`. **Breaking:** `release verify` and `verifyDownload` now require the expected project (`--project NAME`, `project`) and refuse a manifest for any other. `release watch` and `createReleaseWatcher` now alert on every unpublished manifest signed with the key, whatever its project, and no longer take `--project` or `project`.

### Patch Changes

- c3a8dcd: `equalBytes(a, b)` compares two byte arrays, and `fromHex(hex)` decodes lowercase hex into bytes, returning a `Result`. The client, the appender's `sameContent` and core's proof checks use `equalBytes`, and `tessellog proof verify --leaf-hash` uses `fromHex`.
- f8b3bad: A `--help` or `-h` after `--` is a file name, not a request for help, so `tessellog append … -- -h` adds the file `-h`.
- 9590c57: Errors thrown or rejected with something other than an `Error`, such as a custom `fetch` rejecting with a string, are now reported by what they were rather than as "undefined"; core exports `messageOf`. `openSealedEvent` and `auditEvidence` try every key given for an actor, so evidence signed after a key rotation verifies when the auditor holds both keys.
- b574018: The trust store can no longer move backwards when checks run at the same time. Two checks sharing a store used to save in the order they finished, so a slower one could put an older checkpoint back, after which a fork of that older point was accepted. **Breaking for custom stores:** `CheckpointStore.save(signedCheckpoint, replaces)` must write only if the store still holds `replaces`, and return whether it did. When the store has changed, the client checks again against what it holds now and doesn't save an older checkpoint over a newer one; a monitor reports the change. `createFileCheckpointStore` takes a lock file, `<path>.lock`, so two processes can share one `--state` file, and treats a lock older than 30 seconds as left by a crash.
- Updated dependencies [ac816e8]
- Updated dependencies [9ee64da]
- Updated dependencies [cb4eee7]
- Updated dependencies [0544a11]
- Updated dependencies [f8b3bad]
- Updated dependencies [1b8196b]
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
- Updated dependencies [2a63465]
- Updated dependencies [bdf5dbf]
- Updated dependencies [f8b3bad]
- Updated dependencies [19a2bdb]
- Updated dependencies [b9d4a01]
- Updated dependencies [0544a11]
- Updated dependencies [e6bc556]
- Updated dependencies [a0446a4]
- Updated dependencies [17b5da7]
- Updated dependencies [83c4cec]
- Updated dependencies [41e42df]
- Updated dependencies [d099964]
- Updated dependencies [9590c57]
- Updated dependencies [fbc10aa]
- Updated dependencies [ca5646b]
- Updated dependencies [b1873bf]
- Updated dependencies [2ff307d]
- Updated dependencies [61ae5b4]
- Updated dependencies [0544a11]
- Updated dependencies [3c5cf53]
- Updated dependencies [b574018]
- Updated dependencies [ffd9f46]
- Updated dependencies [ff5de09]
- Updated dependencies [78d89c7]
- Updated dependencies [1019dba]
  - @tessellog/appender@0.11.0
  - @tessellog/audit-trail@0.11.0
  - @tessellog/driver-posix@0.11.0
  - @tessellog/core@0.11.0
  - @tessellog/client@0.11.0
  - @tessellog/http@0.11.0
  - @tessellog/witness@0.11.0

## 0.10.0

### Minor Changes

- e167f54: Add `tessellog release publish|verify|watch` (experimental, as it relies on offline proofs): publish a signed manifest of a release's files to a witnessed log, check a download before installing it with no network, and get alerted to releases signed with your key that you didn't publish. The release-transparency tutorial now runs entirely with `npx tessellog`. The functions behind it (`publishRelease`, `verifyDownload`, `createReleaseWatcher`, `formatManifest` and `parseManifest`) are exported from `@tessellog/cli` for your own tooling. Manifests use the format `tessellog/release/v1`.

### Patch Changes

- Updated dependencies [a04b0b7]
- Updated dependencies [d466dbe]
- Updated dependencies [b44c21f]
  - @tessellog/audit-trail@0.10.0
  - @tessellog/client@0.10.0
  - @tessellog/appender@0.10.0
  - @tessellog/core@0.10.0
  - @tessellog/driver-posix@0.10.0
  - @tessellog/http@0.10.0
  - @tessellog/witness@0.10.0

## 0.9.0

### Minor Changes

- dda608f: New command: `tessellog audit EVIDENCE --log-key KEY --actor-key KEY`, which checks an audit trail's evidence file offline, as `auditEvidence` does, and exits 0, 1, 2 or 3. Auditors no longer need to write a script.

### Patch Changes

- dda608f: More tests, found by mutation testing, and a documented limit: an audit can't tell that events were left off the end of a session, so close each session with a final event.
- Updated dependencies [dda608f]
  - @tessellog/audit-trail@0.9.0
  - @tessellog/appender@0.9.0
  - @tessellog/client@0.9.0
  - @tessellog/core@0.9.0
  - @tessellog/driver-posix@0.9.0
  - @tessellog/http@0.9.0
  - @tessellog/witness@0.9.0

## 0.8.0

### Patch Changes

- dcefa47: Ctrl-C no longer leaves a log locked. Under `npx`, a terminal's Ctrl-C reaches the command twice, and the second signal stopped `serve` before it released the log's lock, so the next `serve` refused to start. Repeated signals now just wait for the clean shutdown.
- Updated dependencies [dcefa47]
- Updated dependencies [36538a0]
  - @tessellog/http@0.8.0
  - @tessellog/appender@0.8.0
  - @tessellog/client@0.8.0
  - @tessellog/core@0.8.0
  - @tessellog/driver-posix@0.8.0
  - @tessellog/witness@0.8.0

## 0.7.0

### Patch Changes

- @tessellog/appender@0.7.0
  - @tessellog/client@0.7.0
  - @tessellog/core@0.7.0
  - @tessellog/driver-posix@0.7.0
  - @tessellog/http@0.7.0
  - @tessellog/witness@0.7.0

## 0.6.0

### Minor Changes

- 6c8c4df: New package: `@tessellog/cli`, the `tessellog` command. It makes keys (`keygen`), runs a log in a folder (`append`, `serve`) or a witness (`witness`), and checks logs (`verify`, `monitor`, and the experimental `proof make` and `proof verify`).
  
  `@tessellog/client` gains `createMonitor`, which watches a log: each `poll()` proves every new entry, hands it to `onEntry`, and only then trusts the new checkpoint. It takes a `trustStore` to carry on after a restart, and treats an out-of-date checkpoint with the same history as stale rather than as an alarm.

### Patch Changes

- Updated dependencies [6c8c4df]
- Updated dependencies [1ae0d90]
- Updated dependencies [7539255]
- Updated dependencies [0dc5981]
- Updated dependencies [1ae0d90]
- Updated dependencies [0dc5981]
  - @tessellog/client@0.6.0
  - @tessellog/core@0.6.0
  - @tessellog/appender@0.6.0
  - @tessellog/http@0.6.0
  - @tessellog/witness@0.6.0
  - @tessellog/driver-posix@0.6.0
