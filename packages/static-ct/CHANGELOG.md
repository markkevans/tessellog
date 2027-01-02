# @tessellog/static-ct

## 0.14.0

### Patch Changes

- Updated dependencies [695138c]
- Updated dependencies [9500534]
- Updated dependencies [3ee144c]
- Updated dependencies [1997bf6]
- Updated dependencies [496c88a]
- Updated dependencies [0c8ce5f]
- Updated dependencies [45a771b]
- Updated dependencies [a4a09eb]
  - @tessellog/core@0.14.0
  - @tessellog/appender@0.14.0

## 0.13.2

### Patch Changes

- @tessellog/appender@0.13.2
  - @tessellog/core@0.13.2

## 0.13.1

### Patch Changes

- @tessellog/appender@0.13.1
  - @tessellog/core@0.13.1

## 0.13.0

### Patch Changes

- Updated dependencies [0d9bd23]
- Updated dependencies [1016d27]
- Updated dependencies [f0749e4]
- Updated dependencies [6d0f4c2]
- Updated dependencies [4524a57]
- Updated dependencies [0f24c6a]
- Updated dependencies [061cb7b]
- Updated dependencies [5e7106f]
- Updated dependencies [238769f]
- Updated dependencies [02e625e]
- Updated dependencies [d6b45e2]
- Updated dependencies [7d2357c]
- Updated dependencies [357916e]
- Updated dependencies [0c00692]
- Updated dependencies [8842a34]
  - @tessellog/appender@0.13.0
  - @tessellog/core@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies [96173b4]
- Updated dependencies [1461ac2]
- Updated dependencies [b8aae22]
- Updated dependencies [598f087]
- Updated dependencies [e885c33]
- Updated dependencies [b648be5]
  - @tessellog/core@0.12.0
  - @tessellog/appender@0.12.0

## 0.11.0

### Patch Changes

- 0544a11: `encodeTileLeaf` and `merkleTreeLeafHash` throw `RangeError` for a timestamp outside 64 bits, an issuer key hash that isn't 32 bytes, and a certificate, precertificate or fingerprint chain too long for its length prefix, instead of wrapping them. The static-CT layout refuses an empty certificate or precertificate at `add`. `proveInclusion` returns a failed result for an entry the layout can't hash, instead of rejecting.
- Updated dependencies [ac816e8]
- Updated dependencies [9ee64da]
- Updated dependencies [cb4eee7]
- Updated dependencies [5eb5918]
- Updated dependencies [9c94fe2]
- Updated dependencies [46dab30]
- Updated dependencies [c3a8dcd]
- Updated dependencies [3f97686]
- Updated dependencies [4c559c3]
- Updated dependencies [0544a11]
- Updated dependencies [3230477]
- Updated dependencies [cf71bf0]
- Updated dependencies [f8b3bad]
- Updated dependencies [19a2bdb]
- Updated dependencies [b9d4a01]
- Updated dependencies [0544a11]
- Updated dependencies [e6bc556]
- Updated dependencies [41e42df]
- Updated dependencies [d099964]
- Updated dependencies [9590c57]
- Updated dependencies [ca5646b]
- Updated dependencies [b1873bf]
- Updated dependencies [61ae5b4]
- Updated dependencies [3c5cf53]
- Updated dependencies [ffd9f46]
- Updated dependencies [ff5de09]
- Updated dependencies [78d89c7]
- Updated dependencies [1019dba]
  - @tessellog/appender@0.11.0
  - @tessellog/core@0.11.0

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

### Patch Changes

- @tessellog/appender@0.8.0
  - @tessellog/core@0.8.0

## 0.7.0

### Patch Changes

- @tessellog/appender@0.7.0
  - @tessellog/core@0.7.0

## 0.6.0

### Minor Changes

- 7539255: Node.js 24 is now the minimum (`engines: >=24`). Node.js 22 reaches end of life on 30 April 2027, and CI now tests on Node.js 24 and 26. Browsers and Cloudflare Workers are unaffected.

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

- Updated dependencies [891d113]
  - @tessellog/appender@0.1.2
  - @tessellog/core@0.1.2

## 0.1.1

### Patch Changes

- d664216: Export types that appear in public signatures, so they can be named: `BundleReader` from `@tessellog/appender`, `EntriesPath` from `@tessellog/driver-object-store` and `CtEntryCommon` from `@tessellog/static-ct`.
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
