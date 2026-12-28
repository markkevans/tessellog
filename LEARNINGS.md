# Learnings: phase 8

## Gotchas

### noble's strict Ed25519 mode is still cofactored
- **Context**: step 8.1, pinning `zip215: false` after mixed-order keys were refused.
- **Issue**: `ed25519.verify(..., { zip215: false })` accepts a signature whose R carries a torsion point, which Go and OpenSSL refuse. A signature made that way by an honest key's owner was accepted by tessellog alone.
- **Solution**: refuse R with a torsion component (and torsion in A at parse time); then the cofactored and exact equations agree. A crafted vector, checked against `node:crypto`, pins it.

### `gh run list --commit` needs the full SHA
- **Context**: watching CI after pushing 8.2.
- **Issue**: a short SHA matches nothing, so an until-loop waiting for `completed` never ends.
- **Solution**: pass `$(git rev-parse HEAD)`.

### V8 coverage can't parse `.vue` files
- **Context**: adding `docs/verifier/**` to the coverage include.
- **Issue**: `PARSE_ERROR` on `Verifier.vue`.
- **Solution**: include `docs/verifier/**/*.ts` and keep every decision in `check.ts`, so the component only reads the form.

## Patterns that worked

### An upstream accumulated digest is a compact vector
- **What**: torchwood's tests hash every proof they build into one SHA-256; reproducing that digest checks 42,893 subtree proofs against Go with no vector file.
- **Why it works**: the line format is in the test source, and the constant is upstream's own expected value.
- **Cost**: build each case's hashes once; recomputing roots per assertion took minutes under coverage.

## Decisions made

### The Strands adapter is a subpath, not a package
- **Options considered**: a new `@tessellog/audit-trail-strands` package vs `@tessellog/audit-trail/strands`.
- **Decision**: a subpath with an optional peer dependency (2026-12-26).
- **Rationale**: no new npm placeholder or trusted-publisher setup, and the audit trail's main entry stays free of Strands.

## Edge cases

## Mirror (8.6)

- **Building subtree proofs from leaves is O(n) per package.** A 70,000-entry mirror test spent 54s in the fixture (274 packages, each proof rehashing the whole tree). Mirror tests stay at tile-boundary sizes; core already covers level-2 tiles.
- **`Promise.withResolvers` is outside our TypeScript lib**, so lint reports it as unresolved. Gate with a `let release` captured from `new Promise`, as the appender tests do.
- **`fetch` with a streamed body needs `duplex: "half"`, which `RequestInit` doesn't declare.** Pass the options as a variable rather than a literal.
- **Hand mutants found a redundant check** (upload end behind the mirror checkpoint): without tickets no target can be behind it. Checks that only tickets make reachable come back with the ticket tests.

## Mirror client, appender and interop (8.7, 8.8)

- **A recursion over resolved promises starves the event loop.** The first mirror client retried `add-checkpoint` conflicts forever; every step was a microtask, so Vitest's timeout never fired and the run hung. Bound every retry loop before writing its test, and expect a hang rather than a timeout when one is missing.
- **The appender publishes an empty checkpoint at size 0 on start-up**, so the first mirror push is size 0. A test that counts pushes must expect it.
- **Go's `ServeMux` strips the port before matching a host pattern.** Sunlight registers each witness under `host + path` from its `SubmissionPrefix`, so a prefix with a port never matches and every route answers 404. Interop uses `https://127.0.0.1` (Sunlight requires https) and talks plain HTTP to the port it listens on.
- **Sunlight stores mirrored entry bundles gzip-compressed** (`1f8b`), for a static server to serve with `Content-Encoding: gzip`. Hash tiles are plain. A client reading the directory must decompress bundles; `tessellog verify` passed regardless because an inclusion proof needs only hash tiles.
- **Sunlight's mirror is an internal package**, so interop runs the `sunlight` binary (a Go `tool` directive pins it at 7622dc0) with a SQLite lock database (created through Python, since its table must exist), a tlog-list file and an inception date of today.
- **No Go client pushes to a mirror yet**, so the reverse direction checks our mirror's copy and cosignature with Go rather than having Go push to it.
