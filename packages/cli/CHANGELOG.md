# @tessellog/cli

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
