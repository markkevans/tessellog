---
"@tessellog/appender": patch
"@tessellog/driver-conformance": patch
---

The in-memory coordinator ignores a request to forget entries before a smaller size than it already has, as the DynamoDB and D1 coordinators do. It used to move its retained index back, so later entries were read and numbered from the wrong place. The conformance suites check this, and that every log driver refuses to collect garbage up to a smaller size.
