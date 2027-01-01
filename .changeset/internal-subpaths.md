---
"@tessellog/core": minor
"@tessellog/appender": minor
"@tessellog/driver-object-store": minor
"@tessellog/audit-trail": minor
"@tessellog/cli": minor
---

Helpers that tessellog's packages share with each other have moved out of the main entry points into `@tessellog/core/internal` and `@tessellog/appender/internal`, which make no promise between releases (ADR 18). `partialBundlesPrefix`, `partialTilesPrefix` and `sameKey` are removed. The object-store contracts, `LeaseLostError` and `createMemoryCoordinator` are exported only from `@tessellog/driver-object-store`, and `BundleAddress` only from `@tessellog/core`. audit-trail's sealing steps and the CLI's `runCli` are no longer exported. See UPGRADING.md for each name.
