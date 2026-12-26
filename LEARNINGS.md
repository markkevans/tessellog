# Learnings: phase 8

## Gotchas

### noble's strict Ed25519 mode is still cofactored
- **Context**: step 8.1, pinning `zip215: false` after mixed-order keys were refused.
- **Issue**: `ed25519.verify(..., { zip215: false })` accepts a signature whose R carries a torsion point, which Go and OpenSSL refuse. A signature made that way by an honest key's owner was accepted by tessellog alone.
- **Solution**: refuse R with a torsion component (and torsion in A at parse time); then the cofactored and exact equations agree. A crafted vector, checked against `node:crypto`, pins it.

## Patterns that worked

## Decisions made

### The Strands adapter is a subpath, not a package
- **Options considered**: a new `@tessellog/audit-trail-strands` package vs `@tessellog/audit-trail/strands`.
- **Decision**: a subpath with an optional peer dependency (2026-12-26).
- **Rationale**: no new npm placeholder or trusted-publisher setup, and the audit trail's main entry stays free of Strands.

## Edge cases
