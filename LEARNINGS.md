# Learnings: act on the review

## Gotchas

### 100% coverage hid seven write-path defects
- **Context**: every reproduced finding sat in code at 100% line and branch coverage.
- **Issue**: tests asserted outputs the authors thought of, not the invariants the product exists for, and never injected storage faults.
- **Solution**: invariant checks and fault injection (phase 1).

### The object-store compare-and-swap was never exercised
- **Context**: its only test stubbed `advanceTreeState` to return false.
- **Issue**: the driver re-read the size at write time, so a stale update passed.
- **Solution**: test with real interleaved writers, never a stubbed compare-and-swap.

### Running the whole suite unthrottled times out emulator and timing tests
- **Context**: `pnpm vitest run packages examples docs` without `--maxWorkers` pushed the load average to 228.
- **Issue**: Miniflare, snippet and polling tests timed out; all pass alone.
- **Solution**: always pass `--maxWorkers` (3–4) for broad runs, as the gate does.

### A "last index of" helper made a test pass vacuously
- **Context**: the durability test looked for the calls after `rename <tile>`; tiles moved to `link`, so `lastIndexOf` returned -1 and the helper checked the whole log.
- **Issue**: the test kept passing though it no longer tested anything.
- **Solution**: helpers that search a log must fail when the anchor call is missing.

### The model test found a bug in the harness itself
- **Context**: a seed published an empty checkpoint first.
- **Issue**: `checkLogInvariants` asked for a consistency proof from size 0, which `consistencyProofFromTiles` rejects.
- **Solution**: an empty checkpoint is consistent with anything; skip the proof.

### Prove a model test can fail
- **Context**: a model test written after the fixes passes straight away.
- **Solution**: temporarily disable the defences (integrator root check, publisher consistency check) and confirm most seeds fail, then restore.

### Bounded retries without jitter collide in lockstep
- **Context**: step 1.7 bounded DynamoDB reservation retries with a deterministic doubling backoff.
- **Issue**: writers that lost together waited identically and collided again until they ran out of attempts; the conformance concurrency test failed intermittently in a later gate.
- **Solution**: equal jitter (half fixed, half random), and a 30-writer test that fails reliably without it.

### Conditional writes need a real race to test
- **Context**: step 4.1; every S3 and R2 `onlyIf`/`IfNoneMatch` mutant survived.
- **Issue**: `replace` compares content before its conditional put, so sequential tests never reach the condition; the S3 test faked the failure in middleware, which passes without the condition being sent.
- **Solution**: a rival write lands between the read and the conditional put (S3 middleware, a wrapped R2 bucket), and the store must report a lost race with the rival's content kept. Floci and Miniflare both honour the conditions.

### Every integrator run schedules the follower
- **Context**: the shutdown follow-retry test passed without the shutdown retry.
- **Issue**: the start-up integration overlapped the add, so a second follow retried first.
- **Solution**: wait for the start-up follow before adding, so the only later follow is shutdown's.

### Copying immutable arrays on a hot path is quadratic
- **Context**: the pushback rewrite in step 3.1 rebuilt `[...awaiting, index].filter(...)` on every add.
- **Issue**: with thousands of entries in flight it took 45% of CPU when appending to memory. The tests, which run a few entries at a time, couldn't show it.
- **Solution**: a sealed `Set` (ADR 4 amendment). Profile with `node --cpu-prof --import tsx` after any change to per-entry code.

### The bench's memory-driver figure is mostly waiting
- **Context**: `bench/run.ts` waits for publication after every 4,096 entries, with a 100 ms checkpoint interval.
- **Issue**: after the pushback fix, 63% of a profiled run was idle, so "entries per second" measures the checkpoint interval as much as the code.

### Disk throughput is set by sequencing, one batch at a time
- **Context**: timing POSIX driver calls during the append bench.
- **Issue**: `sequence` runs serially at about 23 ms per batch whatever its size, so 256-entry batches cap throughput near 11,000/s.

### Storage locks must fit every write the driver makes
- **Context**: step 4.4, documenting S3 Object Lock and R2 bucket locks.
- **Issue**: the object-store driver rewrote identical tiles after a crash with a plain put. S3 Object Lock allows that (a new version), but an R2 bucket lock refuses it with 409, checked before any If-None-Match, so the log would have stalled.
- **Solution**: write tiles and bundles once (`ObjectStore.create`), and when the store refuses or the key exists, compare the stored content. Check lock claims against an emulator (Floci implements Object Lock) and the provider's docs.

## Decisions made

### The appender reads the stored checkpoint without checking its signature
- **Options considered**: verify the stored checkpoint (needs the log's public key, which the appender doesn't have) vs parse its body only.
- **Decision**: parse only.
- **Rationale**: a planted checkpoint can only make the log refuse to sign, never make it sign something wrong.

### Break the driver contract in 0.10
- **Options considered**: a clean break vs optional fields with fallbacks.
- **Decision**: clean break (Mark, 2026-12-24).
- **Rationale**: 0.x, and fallbacks would keep the weaknesses in old drivers.

### Include an AWS KMS signer package
- **Decision**: include `@tessellog/signer-aws-kms` (Mark, 2026-12-24); needs a placeholder publish and trusted-publisher setup.

## Edge cases

- Two processes taking over the same stale POSIX lock at once: the loser's create-only open fails and it then sees the winner's live process. A narrow window remains if one reads the stale lock, the other removes and recreates it, and the first then removes the new lock; documented, not solved (Node has no flock).

### A changeset's commit hash doesn't identify it
- **Context**: merging the package changelogs into one root `CHANGELOG.md` (phase 7).
- **Issue**: changesets prefixes each entry with the commit that added it, and nine commits added more than one changeset. Matching on the hash silently folded the second change into the first, so `tessellog audit` vanished from 0.9.0.
- **Solution**: match on the hash and the text together; a test covers two changes from one commit.
