---
"@tessellog/driver-conformance": minor
---

`faultyDriver` takes two new fault kinds, `land-then-fail` and `land-then-crash`, which let the chosen call reach the real driver and then report a failure, as storage that times out after writing does.
