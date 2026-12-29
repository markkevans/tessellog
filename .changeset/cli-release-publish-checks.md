---
"@tessellog/cli": minor
---

`publishRelease` takes the log's `logVerifier` (and optionally `origin` and `witnessPolicy`) and returns a `PublishOutcome`: `published` (with the release), `failed` or `incomplete`. It succeeds only when the proof it returns verifies the manifest it just signed, as `verifyDownload` checks it. A release beyond the log's latest checkpoint, as after a 202 reply, or a proof that doesn't meet the witness policy, is incomplete, and `tessellog release publish` then exits 2. A log could make it return a proof for another entry, or from a checkpoint it had not checked.
