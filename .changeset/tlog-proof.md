---
"@tessellog/core": minor
"@tessellog/client": minor
---

Experimental: offline proofs in the C2SP `tlog-proof` format. `formatTlogProof` and `parseTlogProof` write and read them, and `verifyTlogProof` checks one against a leaf hash, the log's key and an optional witness policy. It returns `verified`, `failed` (something is proven wrong) or `incomplete` (the witness policy is not met). `LogClient.tlogProof({ index, extra? })` makes one from the latest checkpoint. The spec is still a draft, so these APIs may change in a minor release until it is tagged.
