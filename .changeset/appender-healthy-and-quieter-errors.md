---
"@tessellog/appender": minor
---

`status()` reports `healthy`, which is false while there has been a background failure since the last checkpoint was published, so health checks no longer compare timestamps themselves. A background failure that keeps happening is passed to `onError` once, then again only when its message changes, when it returns after a publication, or after `errorRepeatInterval` (a new option, five minutes by default). It used to be reported on every attempt.
