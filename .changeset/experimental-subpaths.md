---
"@tessellog/core": minor
"@tessellog/witness": minor
"@tessellog/driver-posix": minor
"@tessellog/driver-conformance": minor
"@tessellog/audit-trail": minor
"@tessellog/cli": minor
---

Experimental features, which follow standards that are still drafts, are now imported from `/experimental` paths (ADR 18): offline proofs and subtree proofs and keys from `@tessellog/core/experimental`, mirrors from `@tessellog/witness/experimental`, `@tessellog/driver-posix/experimental` and `@tessellog/driver-conformance/experimental`, audit evidence from `@tessellog/audit-trail/experimental`, and the release library from `@tessellog/cli/experimental`. `AuditEvent` is no longer exported. The API reference now documents audit-trail's `/node` and `/strands` as well. See UPGRADING.md for each name.
