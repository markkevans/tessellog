---
"@tessellog/cli": patch
---

`publishRelease` and `tessellog release publish` now check that the log's entry at the returned index is the signed manifest, and report a release the log has sequenced but not yet published (a 202 reply). A log that returned another entry's index used to produce a proof for that entry, and a 202 was reported as a missing checkpoint or an index outside it.
