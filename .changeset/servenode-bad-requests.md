---
"@tessellog/http": patch
---

`serveNode` answers 400 to a request it can't turn into a fetch `Request`, such as the `TRACE` method or a target like `//`. Before, building the request threw outside the error handling and the uncaught exception stopped `tessellog serve`, `tessellog witness` or any other server built on `serveNode`.
