---
"@tessellog/client": minor
---

`latestCheckpoint()` and `tlogProof()` now return `{ ok: false, error: "cannot read the checkpoint: …" }` when the checkpoint can't be fetched, for example on a server error or a network failure, instead of throwing. Every client method now reports failures as a `Result`.
