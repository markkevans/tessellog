---
"@tessellog/witness": minor
"@tessellog/appender": patch
---

The witness refuses a request body larger than `maxRequestBytes` (1 MiB by default) with 413, without reading it all. The witness client refuses a reply larger than `maxReplyBytes` (256 KiB by default) and takes an abort signal; the appender uses it so a witness that doesn't answer within the timeout has its request cancelled, not just ignored.
