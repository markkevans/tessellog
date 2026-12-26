# Plan: phase 8, the remaining comparison items (2026-12-26, Mark approved the scope)

## Goal

Ship mixed-order key refusal, a Strands adapter for the audit trail, a browser verifier, `sign-subtree` and tlog-mirror.

## Acceptance criteria

- [ ] Ed25519 verifier keys with a torsion component are refused at parse time (Wycheproof vectors).
- [ ] `@tessellog/audit-trail/strands` records a Strands agent's prompts, replies, tool calls and results; the example uses it.
- [ ] A docs-site page verifies an offline proof or audit evidence in the browser, uploading nothing.
- [ ] The witness serves the optional `sign-subtree` endpoint (ML-DSA-44 only) and the witness client can call it; interop with transparency-dev/witness.
- [ ] A tlog-mirror (c2sp.org/tlog-mirror v0.1.0): a mirror server and store, the log pushing entries to mirrors, a CLI command; interop with a Go mirror. Experimental until the spec reaches 1.0.
- [ ] Gate, interop, pack-smoke and CI green after every step; docs and changesets with each.

## Steps

### Step 8.1: refuse mixed-order Ed25519 verifier keys.

**Test**: Wycheproof `ed25519_test.json` (C2SP/wycheproof @ cb2308fa) tcId 160–180 public keys are refused by `parseVerifierKey` and cosigner verifier parsing with the existing "not a safe Ed25519 public key" message; honest keys and upstream note vectors still parse.
**Implementation**: `isTorsionFree()` beside the small-order check in `note-keys.ts`; ADR 12 amendment (not required by RFC 8032 or Go; closes one verifier-disagreement case).

### Step 8.2: `@tessellog/audit-trail/strands`.

**Test**: a scripted Strands agent (the example's offline Claude) records prompt, model_response, tool_call and tool_result events in order, via the subpath.
**Implementation**: `recordAgent({ agent, session })` moved from `examples/agent-audit`; `@strands-agents/sdk` as an optional peer dependency; the example keeps only its approval hook; pack-smoke checks the subpath.

### Step 8.3: a browser verifier on the docs site.

**Test**: the page's logic (`docs/verifier/*.ts`, tested in `docs/test`) verifies a `.tlog-proof` against a key and optional policy, and audit evidence against log and actor keys, giving verified, failed or incomplete with the problems; the docs site builds.
**Implementation**: a thin Vue component on a new "Verify a proof" page, using `@tessellog/core` and `@tessellog/audit-trail` (both browser-safe); nothing leaves the browser.

### Step 8.4: subtree consistency proofs in core.

**Test**: valid-subtree rules and subtree consistency proof verification (draft-ietf-plants-merkle-tree-certs-07 §4.1, §4.4) against vectors generated from Go (transparency-dev or torchwood, commit recorded), plus building proofs from tiles agreeing with them at tile-boundary sizes.
**Implementation**: `isValidSubtree`, `verifySubtreeConsistency`, `subtreeConsistencyProofFromTiles`; experimental like tlog-proof.

### Step 8.5: the witness's `sign-subtree` endpoint and client.

**Test**: request parsing and every status code in tlog-witness v1.1.0 (400, 403, 404, 422, 200), ML-DSA-44 only; the witness client's `signSubtree`; interop both ways with transparency-dev/witness @ 1b51d1e.
**Implementation**: in `@tessellog/witness`; docs (witnessing guide); ADR.

### Step 8.6: the mirror server and its store.

**Test**: the tlog-mirror v0.1.0 behaviour (pending checkpoint, entry packages, ticket, status codes 200/202/400/404/409/422, never signing before entries are durable, serving tiles with the mirror's cosignature), drawing on Sunlight's script tests as a checklist; a conformance suite for `MirrorStore` run against memory and POSIX.
**Implementation**: `createMirror` in a new module of `@tessellog/witness` (or a new package if it grows), memory and POSIX stores; ADR (experimental).

### Step 8.7: the log pushes to mirrors.

**Test**: an appender with `mirrors` pushes checkpoints and entry packages after publishing, resumes from the mirror's ticket after 409/202, and reports failures through `onError`; end to end with 8.6.
**Implementation**: a mirror client beside the witness client; appender option.

### Step 8.8: `tessellog mirror`, interop and docs.

**Test**: the CLI command runs a mirror; interop with Sunlight's mirror (Go) in `interop/run.sh`, both directions where possible.
**Implementation**: CLI command, operations/witnessing guide sections, pack-smoke.
