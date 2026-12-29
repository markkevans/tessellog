---
"@tessellog/cli": minor
---

`publishRelease` returns a `PublishOutcome`: `published` (with the release), `failed` or `incomplete`. It succeeds only when the log proves that the entry at the returned index is the manifest it just signed. A release beyond the log's latest checkpoint, as after a 202 reply, is incomplete, and `tessellog release publish` then exits 2. A log that returned another entry's index used to produce a proof for that entry.
