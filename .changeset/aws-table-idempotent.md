---
"@tessellog/driver-aws": patch
---

`createTessellogTable` succeeds when the table already exists, so it is safe to call every time a log starts.
