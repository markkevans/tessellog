# @tessellog/cli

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
