# @tessellog/cli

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
