---
"@tessellog/http": patch
---

`serveNode` now passes the request's headers on to the handler. It used to drop them, so a wrapper that checked an `Authorization` header, as in the guide's "Who may add records", never saw it.
