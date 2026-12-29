---
"@tessellog/appender": patch
"@tessellog/driver-object-store": patch
"@tessellog/driver-conformance": patch
---

The in-memory driver and coordinator no longer mislabel entries when asked to read from below the collected size. They returned the retained entries labelled with the requested index; they now label them with their own. The conformance suites check this for every driver.
