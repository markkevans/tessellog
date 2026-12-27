---
"@tessellog/witness": minor
"@tessellog/core": minor
"@tessellog/appender": minor
"@tessellog/cli": minor
"@tessellog/driver-posix": minor
"@tessellog/driver-conformance": minor
---

`createMirror` (experimental) runs a C2SP tlog-mirror. It takes a log's checkpoints through `add-checkpoint` without cosigning them, takes the entries through `add-entries` in 256-aligned packages, checking each package's subtree consistency proof before storing it, and cosigns a checkpoint only once its stored tiles reproduce the checkpoint's root. It answers 202 after a partial upload and 409 with where to resume, with a ticket that lets a client finish an upload after the pending checkpoint moves on, accepts gzip-compressed uploads, never moves its checkpoint back, and serves its copy of each log through tlog-tiles under the SHA-256 of the origin. `createMirrorClient` pushes a log to a mirror, resuming from its 409 and 202 replies, and the appender's `mirroring` option pushes every published checkpoint and its entries to a list of mirrors. `tessellog mirror` runs a mirror, and `tessellog serve --mirror "KEY URL"` pushes to one. `createMemoryMirrorStore` holds a mirror in memory, `openPosixMirrorStore` (driver-posix) keeps it in a directory laid out as the mirror serves it, and `describeMirrorStore` (driver-conformance) checks any `MirrorStore`. In core, `parseTilePath` reads a canonical tile or entry bundle path.
