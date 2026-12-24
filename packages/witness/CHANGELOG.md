# @tessellog/witness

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
