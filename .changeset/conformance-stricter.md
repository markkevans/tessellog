---
"@tessellog/driver-conformance": patch
---

The conformance suites check more: later sequenced entries survive repeated garbage collection, a restarted driver resumes collecting from where it stopped, a renewed lease lasts its full duration, and refusals must be real `Error`s rather than any rejection. A driver that passed before may now fail if it rejects with something other than an `Error` or renews its lease incorrectly.
