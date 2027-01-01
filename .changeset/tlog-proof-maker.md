---
"@tessellog/client": minor
"@tessellog/audit-trail": minor
"@tessellog/cli": minor
---

`LogClient.tlogProof` and `tlogProofs` move to `createTlogProofMaker(options)` in `@tessellog/client/experimental`, which takes the same options as `createLogClient` and makes one proof (`make`) or several against one checkpoint (`makeAll`), so nothing experimental is left on `LogClient` (ADR 18). `exportSession` takes the maker as `proofs`, and `publishRelease` takes it as `proofs` alongside `client`.
