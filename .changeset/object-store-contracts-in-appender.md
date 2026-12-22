---
"@tessellog/appender": patch
"@tessellog/driver-object-store": patch
"@tessellog/driver-conformance": patch
---

`ObjectStore`, `Coordinator` and `Lease` are now defined in `@tessellog/appender` and re-exported unchanged by `@tessellog/driver-object-store`. The conformance suites check drivers against these real contracts instead of local copies.
