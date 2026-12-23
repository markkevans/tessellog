# @tessellog/driver-aws

## 0.9.0

### Patch Changes

- @tessellog/appender@0.9.0
  - @tessellog/core@0.9.0
  - @tessellog/driver-object-store@0.9.0

## 0.8.0

### Patch Changes

- @tessellog/appender@0.8.0
  - @tessellog/core@0.8.0
  - @tessellog/driver-object-store@0.8.0

## 0.7.0

### Patch Changes

- @tessellog/appender@0.7.0
  - @tessellog/core@0.7.0
  - @tessellog/driver-object-store@0.7.0

## 0.6.0

### Minor Changes

- 7539255: Node.js 24 is now the minimum (`engines: >=24`). Node.js 22 reaches end of life on 30 April 2027, and CI now tests on Node.js 24 and 26. Browsers and Cloudflare Workers are unaffected.

### Patch Changes

- 1ae0d90: `createTessellogTable` succeeds when the table already exists, so it is safe to call every time a log starts.
- Updated dependencies [7539255]
- Updated dependencies [0dc5981]
- Updated dependencies [1ae0d90]
- Updated dependencies [0dc5981]
  - @tessellog/core@0.6.0
  - @tessellog/appender@0.6.0
  - @tessellog/driver-object-store@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [98e0e4d]
  - @tessellog/core@0.5.0
  - @tessellog/appender@0.5.0
  - @tessellog/driver-object-store@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [b4266cc]
  - @tessellog/core@0.4.0
  - @tessellog/appender@0.4.0
  - @tessellog/driver-object-store@0.4.0

## 0.3.0

### Patch Changes

- 62c2488: Depend on `@aws-sdk/client-s3` and `@aws-sdk/client-dynamodb` 3.1194.
- 53cd47c: Each package's npm page now links to the documentation site, and its README links to the guides and its API reference.
- Updated dependencies [53cd47c]
- Updated dependencies [62c2488]
- Updated dependencies [5c8e2ce]
- Updated dependencies [5c8e2ce]
- Updated dependencies [bf11d57]
- Updated dependencies [6f82284]
- Updated dependencies [fc8c6ec]
  - @tessellog/appender@0.3.0
  - @tessellog/core@0.3.0
  - @tessellog/driver-object-store@0.3.0

## 0.2.0

### Patch Changes

- Updated dependencies [1e70018]
  - @tessellog/core@0.2.0
  - @tessellog/appender@0.2.0
  - @tessellog/driver-object-store@0.2.0

## 0.1.2

### Patch Changes

- 891d113: Depend on zod 4.6.7, which fixes GHSA-mrhx-c7xc-m3w5 (high: memory exhaustion while validating oversized constrained collections). Zod 3 has no fixed release. Appender options and their defaults are unchanged.
- Updated dependencies [891d113]
  - @tessellog/appender@0.1.2
  - @tessellog/driver-object-store@0.1.2
  - @tessellog/core@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies [d664216]
  - @tessellog/appender@0.1.1
  - @tessellog/driver-object-store@0.1.1
  - @tessellog/core@0.1.1

## 0.1.0

### Minor Changes

- 3d9ecf7: First release of tessellog, a TypeScript port of Tessera: tile-based transparency logs (C2SP tlog-tiles, tlog-checkpoint, signed-note), with witnessing, antispam, migration, static CT, and POSIX, AWS and Cloudflare drivers.

### Patch Changes

- Updated dependencies [3d9ecf7]
  - @tessellog/core@0.1.0
  - @tessellog/appender@0.1.0
  - @tessellog/driver-object-store@0.1.0
