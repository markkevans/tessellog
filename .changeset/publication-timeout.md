---
"@tessellog/appender": minor
"@tessellog/http": minor
---

`POST /add` no longer waits forever when an entry can't be published, for example while the witnesses needed for publication are unreachable. After `publicationTimeout` (default 30 seconds) the handler answers `202 Accepted` with the entry's index and `Retry-After: 10`: the entry has its place in the log but is not yet published. To support this, `appender.awaitPublication(index, { signal })` accepts an `AbortSignal` and stops waiting when it aborts. The handler also answers `413` instead of `500` when the appender refuses an entry as too large for its layout.
