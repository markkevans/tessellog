---
"@tessellog/core": minor
"@tessellog/driver-posix": minor
---

The POSIX log, antispam, witness and mirror stores record their format (ADR 19). Opening a store writes `tessellog <kind> format 1` to `.state/format`, or to `format` for the other stores, the first time, and refuses a store marked with a format newer than this release reads, or with a marker it can't read.
