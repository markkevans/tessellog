---
"@tessellog/core": minor
"@tessellog/client": minor
"@tessellog/http": patch
"@tessellog/witness": patch
---

The HTTP fetcher gives up on a request after `timeout` (30 seconds by default) and refuses a tile larger than 8 KiB, a checkpoint larger than 1 MiB and an entry bundle larger than `maxResponseBytes` (64 MiB by default), so a slow or hostile log can't hang a verifier or exhaust its memory. Core exports `readCapped`, the capped stream reader the fetcher, the HTTP handler and the witness now share.
