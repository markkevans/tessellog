# @tessellog/http

## 0.10.0

### Patch Changes

- Updated dependencies [b44c21f]
  - @tessellog/appender@0.10.0
  - @tessellog/core@0.10.0

## 0.9.0

### Patch Changes

- @tessellog/appender@0.9.0
  - @tessellog/core@0.9.0

## 0.8.0

### Minor Changes

- dcefa47: The log handler lets web pages on any site read the log's public files (`access-control-allow-origin: *` on the checkpoint, tiles and entry bundles), so a page can check records in the visitor's browser. Adding entries is unchanged.

### Patch Changes

- 36538a0: `serveNode` now passes the request's headers on to the handler. It used to drop them, so a wrapper that checked an `Authorization` header, as in the guide's "Who may add records", never saw it.
- @tessellog/appender@0.8.0
  - @tessellog/core@0.8.0

## 0.7.0

### Patch Changes

- @tessellog/appender@0.7.0
  - @tessellog/core@0.7.0

## 0.6.0

### Minor Changes

- 7539255: Node.js 24 is now the minimum (`engines: >=24`). Node.js 22 reaches end of life on 30 April 2027, and CI now tests on Node.js 24 and 26. Browsers and Cloudflare Workers are unaffected.
- 1ae0d90: `POST /add` no longer waits forever when an entry can't be published, for example while the witnesses needed for publication are unreachable. After `publicationTimeout` (default 30 seconds) the handler answers `202 Accepted` with the entry's index and `Retry-After: 10`: the entry has its place in the log but is not yet published. To support this, `appender.awaitPublication(index, { signal })` accepts an `AbortSignal` and stops waiting when it aborts. The handler also answers `413` instead of `500` when the appender refuses an entry as too large for its layout.

### Patch Changes

- Updated dependencies [7539255]
- Updated dependencies [0dc5981]
- Updated dependencies [1ae0d90]
- Updated dependencies [0dc5981]
  - @tessellog/core@0.6.0
  - @tessellog/appender@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [98e0e4d]
  - @tessellog/core@0.5.0
  - @tessellog/appender@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [b4266cc]
  - @tessellog/core@0.4.0
  - @tessellog/appender@0.4.0

## 0.3.0

### Patch Changes

- 53cd47c: Each package's npm page now links to the documentation site, and its README links to the guides and its API reference.
- 62c2488: Depend on `@noble/curves` and `@noble/hashes` 2.x.
- Updated dependencies [53cd47c]
- Updated dependencies [62c2488]
- Updated dependencies [5c8e2ce]
- Updated dependencies [5c8e2ce]
- Updated dependencies [bf11d57]
- Updated dependencies [6f82284]
- Updated dependencies [fc8c6ec]
  - @tessellog/appender@0.3.0
  - @tessellog/core@0.3.0

## 0.2.0

### Patch Changes

- Updated dependencies [1e70018]
  - @tessellog/core@0.2.0
  - @tessellog/appender@0.2.0

## 0.1.2

### Patch Changes

- 891d113: Depend on zod 4.6.7, which fixes GHSA-mrhx-c7xc-m3w5 (high: memory exhaustion while validating oversized constrained collections). Zod 3 has no fixed release. Appender options and their defaults are unchanged.
- Updated dependencies [891d113]
  - @tessellog/appender@0.1.2
  - @tessellog/core@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies [d664216]
  - @tessellog/appender@0.1.1
  - @tessellog/core@0.1.1

## 0.1.0

### Minor Changes

- 3d9ecf7: First release of tessellog, a TypeScript port of Tessera: tile-based transparency logs (C2SP tlog-tiles, tlog-checkpoint, signed-note), with witnessing, antispam, migration, static CT, and POSIX, AWS and Cloudflare drivers.

### Patch Changes

- Updated dependencies [3d9ecf7]
  - @tessellog/core@0.1.0
  - @tessellog/appender@0.1.0
