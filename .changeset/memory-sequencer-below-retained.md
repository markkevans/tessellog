---
"@tessellog/appender": minor
"@tessellog/driver-object-store": patch
"@tessellog/driver-conformance": patch
---

The in-memory driver and the in-memory coordinator now share one sequencer, `createMemoryCoordinator`, which moved to `@tessellog/appender` (`@tessellog/driver-object-store` still exports it). A read from below the collected size throws a `RangeError`. It used to return the retained entries labelled with the requested index.
