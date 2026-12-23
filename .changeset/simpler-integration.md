---
"@tessellog/client": minor
"@tessellog/core": minor
---

Simpler integration.

- `createLogClient` takes the log's origin from its verifier key when `origin` is left out.
- `verifyEntry({ entry, index })` checks the latest checkpoint and proves an entry in one call.
- `trustStore` remembers the last checkpoint a client trusted, and refuses any checkpoint that rewrites its history. `createMemoryCheckpointStore` keeps it in memory, and `createFileCheckpointStore` (from `@tessellog/client/node`) in a file.
- `signerFromKey` and `verifierFromKey` load keys from configuration, ignoring surrounding whitespace, and throw a `RangeError` for an unusable key.
