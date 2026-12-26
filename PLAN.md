# Plan: act on the architecture, code, security and testing review

## Goal

Make tessellog's write path refuse to sign anything it hasn't verified, close the audit-trail gaps, bound every untrusted input, and add the operational and process pieces the review asks for, so the review's findings 1–13 are fixed or explicitly documented.

## Acceptance criteria

- [ ] Each of the review's seven reproductions (A–G in `review-reproductions.test.ts`) exists as a test asserting the fixed behaviour, and passes.
- [ ] The log never signs a checkpoint inconsistent with its previous one, a gap in sequenced entries, or a stale integration: it stops with a clear error instead.
- [ ] A fault-injection driver wrapper and invariant checks are published in `@tessellog/driver-conformance`, and a model test runs random add/crash/restart/tamper sequences against the three invariants (acknowledged indices verify, published checkpoints are mutually consistent, published size never decreases).
- [ ] The `LogDriver`/`Coordinator`/`ObjectStore` contract changes are recorded in an ADR and the changelog as breaking.
- [ ] The audit recorder survives a failed `add`, sessions can be closed and audits can require it, and `tessellog audit` warns without a witness policy.
- [ ] Untrusted parsers never throw (property-based tests), and network reads have size caps and timeouts.
- [ ] Mutation testing covers the appender and drivers and runs on a schedule; a linter runs in CI; actions are pinned by commit; `SECURITY.md` exists.
- [ ] `@tessellog/signer-aws-kms` ships a KMS-backed `NoteSigner`.
- [ ] 100% coverage, typecheck and docs tests pass at every commit; docs updated in the plain voice.

## Phase 1: production gate (findings 1–4, 10, 11)

### Step 1.1: Add a fault-injecting driver wrapper and invariant checks to `@tessellog/driver-conformance`.
**Test**: the wrapper fails a chosen method on its nth call and passes everything else through; the invariant helper reports an acknowledged index that doesn't verify, an inconsistent pair of checkpoints and a shrinking size.
**Implementation**: `faultyDriver(inner, plan)` and `checkLogInvariants(...)` exported from the conformance package.
**Done when**: both are exported, documented in its README, and used by at least one test.

### Step 1.2: `readSequenced` returns batches with their first index, and the integrator refuses a gap (finding 1).
**Test**: reproduction G (a deleted middle batch on POSIX) reports `sequenced entries are missing from index 2` through `onError`, integrates nothing past 2 and publishes no checkpoint past 2; a conformance case for every driver.
**Implementation**: `SequencedBatch = { firstIndex, entries }` in the `LogDriver` and `Coordinator` contracts; update memory, POSIX, object-store memory, DynamoDB and D1; the integrator checks contiguity from the tree size.
**Done when**: G passes as an assertion on every driver.

### Step 1.3: `IntegrationUpdate` carries `fromSize`, and every driver compares against it (finding 4).
**Test**: reproduction A (a stale update from size 0 when the tree is at 10) is refused and the tree stays at 10; a conformance case with two writers' updates interleaved, without stubbing the compare-and-swap.
**Implementation**: `fromSize` in the update; object-store driver passes it to `advanceTreeState`; POSIX and memory drivers check it.
**Done when**: A passes on every driver.

### Step 1.4: The integrator checks that stored tiles reproduce the stored root before extending them (finding 3, write side).
**Test**: reproduction F (one flipped hash in a stored partial tile) makes integration fail with a clear error and no new checkpoint is signed.
**Implementation**: recompute the root of `fromSize` from tiles and compare with the tree state's root before integrating.
**Done when**: F passes as an assertion.

### Step 1.5: The publisher signs only a tree consistent with the last published checkpoint, checked before every publish and at start-up (finding 3, publish side).
**Test**: a tree state restored to an older size than the published checkpoint, or rewritten to an inconsistent root, stops publication with a clear error.
**Implementation**: `consistencyProofFromTiles` + `verifyConsistency` from the stored checkpoint to the new tree before signing.
**Done when**: the restore and rewrite scenarios are refused.

### Step 1.6: Checkpoint writes are conditional on the checkpoint they replace (finding 10).
**Test**: a slow publisher's older checkpoint cannot replace a newer one, on every driver (conformance case).
**Implementation**: `writeCheckpoint(next, { replaces })`; POSIX compares under its lock; `ObjectStore` gains a conditional put (S3 `If-Match`/`If-None-Match`, R2 `onlyIf`, memory). Exact shape decided in this step and recorded in the ADR.
**Done when**: the conformance case passes on every driver, including Floci and Miniflare.

### Step 1.7: DynamoDB index reservation retries a bounded number of times with backoff (finding 10).
**Test**: injected `TransactionCanceledException`s (SDK middleware) are retried with growing delays and give up with a clear error after the limit.
**Done when**: the retry loop can no longer spin forever.

### Step 1.8: POSIX syncs the parent directory after each rename and new directory (finding 2).
**Test**: through an injected file-system interface, every durable write (batches, tree state, checkpoint, tiles, bundles) is followed by a sync of its directory before it is acknowledged.
**Done when**: `add` cannot resolve before its batch's directory entry is durable.

### Step 1.9: POSIX writes full tiles and bundles create-only and refuses to overwrite one with different bytes.
**Test**: rewriting an existing full tile with different content fails integration; rewriting with identical content (a replayed crash) succeeds.
**Done when**: full tiles and bundles can't be silently replaced.

### Step 1.10: The POSIX lock records the process and host, and a lock left by a dead process is taken over (finding 11).
**Test**: a lock naming a process that isn't running is replaced; one naming a live process is refused with its PID in the message; a lock from another host is refused.
**Done when**: a crash no longer needs a manual lock deletion.

### Step 1.11: A model test runs random sequences of add, crash, restart, tamper and publish against the three invariants.
**Test**: seeded random runs on the memory and POSIX drivers; tampering must end in a refusal, never in a broken invariant.
**Done when**: it runs in the normal suite within a few seconds.

### Step 1.12: Record the contract changes and the new refusals in an ADR, the drivers and operations guides, and a breaking changeset.

## Phase 2: audit trail (findings 5, 6)

### Step 2.1: The recorder advances its sequence number only after `add` succeeds (reproduction C).
### Step 2.2: The recorder saves evidence as pending before `add` and confirms it afterwards, so a crash in between leaves an openable record.
### Step 2.3: `closeSession` records a closing event with the event count and refuses further records.
### Step 2.4: `auditEvidence({ requireClosed: true })` and `tessellog audit --require-closed` fail evidence without its closing event (reproduction D).
### Step 2.5: The audit checks that the checkpoints in one evidence file are consistent with each other (and export uses one checkpoint where it can).
### Step 2.6: `tessellog audit` warns when no witness policy is given; docs explain closing, withheld sessions and the one-team threat.
### Step 2.7: Release 0.10.0 (breaking driver contract) after CI is green and you approve.

## Phase 3: bounded input and verifier hygiene (findings 7, 8, 9, 12)

### Step 3.1: The pushback counter counts only entries this process accepted (reproduction B).
### Step 3.2: `parseTlogProof` parses without recursion and refuses more than 63 hashes (reproduction E).
### Step 3.3: The batch and entry decoders (POSIX, object store, DynamoDB, evidence store) work without recursion, sharing one decoder where they duplicate each other.
### Step 3.4: Property-based tests (fast-check) for every untrusted parser: any bytes give a `Result` and never throw, and formatted values parse back to themselves.
### Step 3.5: The witness caps request bodies and matches its path exactly; the witness client caps reply size and cancels on timeout.
### Step 3.6: The HTTP fetcher gets a timeout and a size cap, with defaults.
### Step 3.7: `verifyInclusion`/`verifyConsistency` check hash lengths and non-negative indices; large audits avoid spreading into `Math.max`.
### Step 3.8: The client trust store keeps the signed checkpoint, so a detected fork comes with evidence.
### Step 3.9: Replace `(error: Error)` rejection handlers with a tested `messageOf(unknown)`; `openSealedEvent` tries every key for an actor; `splitKey` checks the length for its algorithm.

## Phase 4: operations and process (finding 13 and the rest)

### Step 4.1: Mutation testing covers the appender and drivers, and a scheduled workflow runs it weekly.
### Step 4.2: `appender.status()` reports integrated size, published size, the lag between them, time since the last checkpoint and the last background failure.
### Step 4.3a: `@tessellog/signer-aws-kms`: an Ed25519 `NoteSigner` backed by an AWS KMS `ECC_NIST_EDWARDS25519` key (needs your npm placeholder publish and trusted-publisher setup before release).
### Step 4.P1: pushback tracks acknowledged indices in a sealed `Set` instead of copying an array on every add (45% of CPU when appending to memory; added 2026-12-25, Mark).
### Step 4.P2: adaptive batching: while a batch is being sequenced, waiting entries collect into the next batch, up to `pushback.maxOutstanding`; `maxSize` still starts a write when nothing is in progress (POSIX was 8,100/s at 256-entry batches, 19,700/s at 4,096).
### Step 4.P3: refresh `docs/guides/performance.md` and the batching docs from a new `pnpm bench`.
### Step 4.3b: the same package gains an RFC 6962 ECDSA P-256 signer backed by an `ECC_NIST_P256` key, for static-CT logs (added 2026-12-24, Mark).
### Step 4.4a: the object-store driver writes tiles and bundles once (`ObjectStore.create`, a conditional create); an existing object with the same content is accepted and different content refused, so R2 bucket locks work on `tile/` (added 2026-12-25, Mark).
### Step 4.4b: Docs: S3 Object Lock and versioning, R2 bucket locks, and a writer that can't rewrite its own storage.
### Step 4.5: `SECURITY.md`, and every action in the workflows pinned by commit.
### Step 4.6: ESLint with typescript-eslint (including no-floating-promises) in CI, and its findings fixed.
### Step 4.R1: (external review P1) the POSIX driver updates its in-memory tree state only after `.state/tree` is durable, so the publisher never signs a size a restart won't find; failure, concurrency and reopen tests, plus a model-test step (added 2026-12-25, Mark).
### Step 4.R2: (review P2) the cloud lease is renewed on a timer from acquire; after a failed renewal every write rejects with "lost the single-writer lease"; ADR 8 amended.
### Step 4.R3: (review P3) the HTTP fetcher and witness client refuse redirects; `serveNode` answers 500 when a handler rejects; the witness handler returns 500 on internal errors; `HEAD` sends no body.
### Step 4.7: Release 0.11.0 (after phase 5).

## Phase 5: adversarial review (2026-12-25, Mark approved)

Sources: five adversarial reviewers (worktrees under `.claude/worktrees/`, failing tests reproduced in the main tree), the second external review of e281612 (findings A–G) and a third external adversarial review of e281612. One commit per step, test first.

### Step 5.1: harness: a `faultyDriver` fault that performs the call and then throws; model-test steps that damage stored tiles, bundles and batch files at rest and delete files; one random seed per run, printed on failure.
### Step 5.2a: the publisher opens the stored checkpoint with the log's own key before using it as the consistency anchor (verifier from the signer where possible, else a `logVerifier` option; refuse to start without one).
### Step 5.2b: check `rootFromTiles` against the tree state before every signature, not only when there is integration work (C1).
### Step 5.2c: with no stored checkpoint and a non-empty tree, refuse to sign until the operator confirms (`firstPublication: true`); document that witnesses and pinned clients are the defence against deleting the checkpoint, and that the signature exists before witnesses answer.
### Step 5.3: sequenced state is bound to its reservation: count and payload hash recorded with each batch (DynamoDB, D1, POSIX); the integrator refuses mismatches, batches starting below the tree size and trees past the counter; POSIX next index is at least the tree size (C2). Decide with Mark how batches pending at upgrade are handled.
### Step 5.4: adds during or after shutdown are refused; drivers refuse writes after close (C3).
### Step 5.5: a refused conditional checkpoint write re-reads storage and adopts the checkpoint it just wrote (H1, external B).
### Step 5.6: a partial entry bundle is checked against its level-0 tile before it is extended (M1, external C).
### Step 5.7: `serveNode` builds the Request inside its error handling and answers 400 (H2).
### Step 5.8: the trust store only moves forward, checked at save time; the file store locks (H3).
### Step 5.9: `release verify --project`, and the watcher alerts on any project signed with the key (H4).
### Step 5.10: a lock naming the current process is stale (H6, external A); renewal retries transient errors until the lease would expire and reports timer errors to onError (M6, external F).
### Step 5.11: refuse `__proto__` keys in audit content (M2); the help check stops at `--` (M4); migration refuses short bundles (M5).
### Step 5.12: low-severity code: duplicate {name, keyId} in policies; stray files in `.state/sequenced` and antispam segments; out-of-range `.state/gc`; GC with a custom entriesPath; static-CT proveInclusion Result, encoder range checks, empty certificates; audit D (failed event resumed) and E (open session in the verdict); file evidence store durability.
### Step 5.13: docs: restore rule is "not older than the last integrated state" (H5); static-CT fields the proof doesn't cover (M3); worst-case batch size; stale-checkpoint signal or its absence; don't share one trust store between latestCheckpoint and a monitor; what a monitor does and doesn't catch.

## Phase 6: refactoring for readability (2026-12-25, Mark approved items 1–16)

No behaviour or public API changes; the existing tests stay green at every step. One commit per step.

### Step 6.1: one `.state/gc` parser shared by the POSIX and object-store drivers.
### Step 6.2: the two "is another writer running?" messages defined once, in the appender, used by all three drivers.
### Step 6.3: DynamoDB and D1 share how a batch payload is stored and read (`driver-object-store/src/entry-framing.ts`).
### Step 6.3b: every sequenced batch carries its payload hash: drop support for batches reserved before 5.3 (no hash), including D1's `ALTER TABLE` on open, and POSIX's legacy batch names if any (added 2026-12-25, Mark).
### Step 6.4: the CLI maps verdicts to exit codes and output streams in one place (`reportVerdict`).
### Step 6.5: the witness and witness client share one definition of the text a witness signs.
### Step 6.6: cosignature helpers (uint64 encoding, byte-length constants, key-pair strings) shared between Ed25519 and ML-DSA-44.
### Step 6.7: `publish` reads as the ADR 15 sequence: previous checkpoint, sign, write.
### Step 6.8: the lease keeper is separated from the leased driver's wiring.
### Step 6.9: the audit recorder's pending-event protocol is two named steps.
### Step 6.10: `auditEvidence` separates event checks, session checks and the message.
### Step 6.11: the client's `readLatest`, `tlogProofs` and `streamEntries` are split into named steps.
### Step 6.12: one promise-to-Result helper in the client.
### Step 6.13: one name each for hash lists, proofs and the tile width in core and the client.
### Step 6.14: small helpers deduplicated: `equalBytes`, the CLI's Result unwrapper, `proof.ts` returns a Result and uses core's hex decoder.
### Step 6.15: the POSIX driver names its next-index rule and batch end.
### Step 6.16: tidy-ups: the trust comparison's double tests, shared ALARM polling, HTTP method checks in one place.

Not in scope, for a later decision: a scheduled run against real AWS (needs an account and credentials in CI), and the independent security review the report recommends before 1.0.

## Phase 7: one changelog and GitHub Releases (2026-12-26, Mark approved)

Changesets writes a changelog per package, but the fourteen packages share one version, so a release's changes are spread over fourteen files, and there are no GitHub Releases.

### Step 7.1: a root `CHANGELOG.md` merged from the package changelogs, kept in sync by a test.

**Test**: merging small package changelogs gives one section per version, each change listed once with the packages it touched, dependency-only bullets dropped, and versions with no changes saying so; a malformed bullet is refused; the committed `CHANGELOG.md` matches what the packages' changelogs give.
**Implementation**: `scripts/release-notes/src` (pure merge, plus a CLI that rewrites `CHANGELOG.md` and writes one version's notes to a file), inside the coverage gate; generate `CHANGELOG.md` for 0.1.0 to 0.10.0.
**Done when**: gate green, `CHANGELOG.md` committed.

### Step 7.2: `release.yml` rewrites `CHANGELOG.md` with the release and creates a GitHub Release.

**Implementation**: after `changeset version`, run the CLI, commit `CHANGELOG.md` with the release, and after pushing, `gh release create v<version>` with that version's notes. Update CLAUDE.md and the release docs.
**Done when**: the workflow change is reviewed; the next release (0.11.0) is its first run.
