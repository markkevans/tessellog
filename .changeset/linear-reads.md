---
"@tessellog/http": patch
"@tessellog/audit-trail": patch
"@tessellog/driver-aws": patch
---

Reading a request body, an object store's evidence and DynamoDB pages no longer copies an array on every step. A full-size entry sent one byte at a time used to cost a server several seconds of CPU per request; it now takes milliseconds.
