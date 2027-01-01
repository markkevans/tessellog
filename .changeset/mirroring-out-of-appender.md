---
"@tessellog/appender": minor
"@tessellog/witness": minor
"@tessellog/cli": minor
---

Mirroring leaves the appender (ADR 18). The appender gains a stable `onPublished(publication)` option, called with each published checkpoint's bytes and size once they are stored, and loses its `mirroring` option. `startMirroring({ mirrors, files, fetch?, onError? })` in `@tessellog/witness/experimental` pushes to tlog-mirrors, fed by `onPublished` and reading from the driver. The appender now refuses options it doesn't know instead of ignoring them. `tessellog serve --mirror` behaves as before.
