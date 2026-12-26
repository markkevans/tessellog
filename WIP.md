# WIP: act on the review

## Current step

Phase 7 is complete.

## Status

✅ Phase 7 done

## Completed

- [x] Reproduced all seven review findings on 5318b07 (A, B, C, D, E, F, G all fail as described).
- [x] Plan approved.
- [x] Step 1.1: faultyDriver and checkLogInvariants in driver-conformance (8 tests). Committed dbba385.
- [x] Step 1.2: SequencedBatch contract, gap refusal (reproduction G on POSIX), all five drivers updated. Committed 6ed4850.
- [x] Step 1.3: fromSize in IntegrationUpdate; memory, POSIX and object-store drivers refuse stale updates (reproduction A). Committed 62588d3.
- [x] Step 1.4: core rootFromTiles; integrator refuses tiles that don't reproduce the recorded root (reproduction F on POSIX). Committed 7ed7e28.
- [x] Step 1.5: published.ts (storedCheckpoint, requireNotBehind, requireConsistent); publisher checks consistency before every signature; integrator checks the tree isn't behind the stored checkpoint before its first run; requireTile moved to tile-reading.ts. Committed a7711c0.
- [x] Step 1.6: ObjectStore.replace (memory, S3 If-Match/If-None-Match, R2 onlyIf etagMatches/etagDoesNotMatch *); writeCheckpoint(checkpoint, replaces) refuses a changed checkpoint on every driver; publisher passes what it last saw. Committed b1cea68.
- [x] Step 1.7: DynamoDB reserve retries at most reserveAttempts (8) times with doubling backoff from reserveBackoffMs (20 ms, capped at 1 s). Committed e8529ed.
- [x] Step 1.8: POSIX files.write syncs the file's directory and the parents of any directories it created, after the rename and before acknowledging. Committed 1de4659.
- [x] Step 1.9: files.writeOnce (hard link, EEXIST compares content); tiles and bundles never replaced with different content. Committed cc0c331.
- [x] Step 1.10: lock holds `PID HOST`; a dead process's lock on the same host is taken over; live, other-host and unreadable locks are refused with specific messages. Committed 3ea4b97.
- [x] Step 1.11: driver-posix/test/model.test.ts, 10 memory + 4 POSIX seeds run concurrently (~7 s); verified it fails (11/14) when the tamper defences are disabled. Fixed checkLogInvariants for an empty first checkpoint, which the model found. Committed 4b86e88.
- [x] Step 1.12: ADR 15 (amends 5 and 8), operations "When things go wrong" for each refusal, breaking changeset, performance refresh (POSIX ~7,500/s, add ~11 ms), CLAUDE.md. Committed b44c21f. **Phase 1 complete.**
- [x] Step 2.1: a session's records run in turn; the sequence advances only after add and save succeed (reproduction C). Committed 39d8470.
- [x] Step 2.2: EvidenceStore pending slot (memory, file, object); recorder saves pending, adds, saves, clears; resumeSession finishes an interrupted event. Committed a04b0b7.
- [x] Step 2.3: SessionRecorder.close() records session_closed with the event count; closed sessions refuse record, close and resume; the kind is reserved. Agent example's createSupportAgent takes EventRecorder (Pick<SessionRecorder, "record">). Committed 2a4931b.
- [x] Step 2.4: auditEvidence requireClosed; a closing event's count and position always checked; tessellog audit --require-closed (reproduction D). Committed 2d1e3e1.
- [x] Step 2.5: client tlogProofs (one checkpoint, shared proofAgainst helper); exportSession uses it; auditEvidence fails events proven against different checkpoints. Committed d466dbe.
- [x] Step 2.6: tessellog audit warns on a verified audit without --policy; agent demo closes its session and audits with requireClosed (new truncation scenario); agent and web-app tutorials use close() and --require-closed, and explain withheld sessions and the one-team risk. Committed 102db27.
- [x] Step 2.7: released 0.10.0 (06464b1); all 13 packages on npm. **Phase 2 complete.**
- [x] Step 3.1: pushback counts in-flight adds plus own acknowledged indices not yet integrated; integration reports the new tree size (reproduction B). Committed 41e42df.
- [x] Step 3.2: parseTlogProof finds the blank line in one scan and decodes the hash lines together; refuses more than 63 (reproduction E). Committed 3c5cf53.
- [x] Step 3.3: core splitLengthPrefixed (generator, no recursion) shared by decodeBundle, POSIX decodeBatch and object-store decodeEntries. Committed 19a2bdb.
- [x] Step 3.3b: readCapped copies into one buffer (65,535 one-byte chunks: 8.9 s → well under 3 s); object evidence store and DynamoDB queryBatches read in loops. Committed 2a63465.
- [x] Step 3.4: fast-check 5.0.1; never-throws and round-trip properties for core parsers, witness requests, static-CT tiles and audit evidence. Found and fixed parsePolicy on prototype-named keywords. Committed e6bc556.
- [x] Step 3.5: witness maxRequestBytes (413); client maxReplyBytes and abort signal; appender cancels at its timeout. Path matching left as "ends with /add-checkpoint" on purpose (prefix mounting). Committed 78d89c7.
- [x] Step 3.6: fetcher timeout and per-resource size caps; core readCapped (chunks joined once) replaces the http and witness copies.
- [x] Fix: DynamoDB reservation backoff gets equal jitter; the gate showed 10 lockstep writers exhausting 8 attempts. Committed 603a643 (jitter) and 3f97686 (3.6).
- [x] Step 3.7: proof verifiers refuse negative indices/sizes and wrong-length hashes; audit gaps found by sorting and reported as ranges (forged sequence 1e9 had run the auditor out of memory). Committed ff5de09.
- [x] Step 3.8: CheckpointStore keeps the signed checkpoint as text (rebuilt from the opened note); body read without re-verifying, so older state files and key rotations still work; browser snippet simplified. Committed 2ff307d.
- [x] Step 3.9: core messageOf; seven (error: Error) handlers now unknown; openSealedEvent tries every key for an actor; splitKey renamed splitEd25519Key (both callers are Ed25519-family, so the fixed length was right). Committed 9590c57. **Phase 3 complete.**
- [x] Step 4.1: Stryker covers the appender and all four drivers (88.75% → 93.34% on the first full run, before the tests found there); weekly `mutation.yml` keeps the report. Survivors checked by hand; new tests for real gaps: D1 lease renewal, R2/S3 conditional puts under a real race, delete batches over 1,000 keys, anchored counts in DynamoDB/D1, DynamoDB/D1 garbage collection, POSIX batch tidying and lock parsing, appender follower retry on shutdown, and more. Conformance lease and refusal checks now require a real `Error`. The rest judged equivalent (backoff timing, ConsistentRead on Floci, redundant reservation conditions, pagination limits, hasCode/hasName sub-guards, waiter bookkeeping). Committed 10ac0a9.
- [x] Step 4.2: `appender.status()` (sync, in-memory): integratedSize, publishedSize, unpublishedEntries, lastPublishedAt (a timestamp, not an age, so it doesn't go stale), lastFailure `{ message, at }` from the onError wrapper. Documented in operations.md "What to watch" with a health-check snippet. Committed cb4eee7.
- [x] Step 4.3a: `@tessellog/signer-aws-kms` with `createKmsSigner` (Ed25519, `ECC_NIST_EDWARDS25519`, `ED25519_SHA_512` over the raw message); core `ed25519VerifierKey`. Floci emulates KMS signing for Ed25519 and P-256, checked with node:crypto. Registered in changesets (fourteen packages), pack-smoke, TypeDoc, Stryker and docs. Committed 61ae5b4.
- [x] Step 4.P1: profile of appending to memory: 45% of CPU in pushback, which copied and filtered its waiting-index array on every add (quadratic in entries in flight). Now a sealed Set (ADR 4 amendment): O(1) per add, O(n) per integration. 200,000 entries: 5.9 s → 4.9 s, with 63% of the rest idle waiting for checkpoints. Committed d099964.
- [x] Step 4.P2: adaptive batching. One write at a time; entries arriving meanwhile all join the next batch (bounded by pushback); left-overs keep the maxSize/maxAge rule, with age from the oldest arrival, so quiet logs don't flood DynamoDB/D1 with tiny batches. Queue is a sealed array (ADR 4 amendment updated). POSIX bench settings: 8,100 → 18,200/s; sequence calls 196 → 26 per 50,000. Committed ac816e8.
- [x] Step 4.P3: full `pnpm bench`: memory 30,030 → 39,307/s, POSIX 7,578 → 16,153/s, with antispam 7,521 → 13,728/s, million-entry build 40.8 → 25.1 s; latency, HTTP and proofs unchanged. performance.md refreshed (no qualifiers, Mark). Committed a265aa3.
- [x] Step 4.3b: core `createRFC6962SignerFrom({ name, publicKeyInfo, signTreeHead, clock })`, tested with node:crypto signing; `createKmsRFC6962Signer` (ECC_NIST_P256, ECDSA_SHA_256 over the raw tree-head input; refuses KEY_AGREEMENT keys and names a vkey would normalise). Static-CT guide section and snippet. Committed 3230477.
- [x] Step 4.4a: `ObjectStore.create` (conditional create); the object-store driver writes tiles and bundles once, accepting identical content (crash retry, or a store that refuses because of a lock) and refusing different content. Found while checking storage locks: S3 Object Lock works as is (Floci: overwrites make versions, deletes make markers, permanent deletes refused, SDK sends CRC32), but R2 bucket locks block overwrites and deletes and check the lock before If-None-Match, so the crash-retry rewrite would have stalled the log. Committed 1019dba.
- [x] Step 4.4b: operations.md "Locking the stored files" (S3 Object Lock compliance mode, writer permissions to withhold, version costs; R2 lock on tile/ with `keepPartialTiles: true`, don't lock checkpoint or .state/). New `keepPartialTiles` option (Mark chose it over turning GC off, which would have kept every entry twice in .state/). AWS conformance suite also runs on an Object Lock bucket. Committed f675bf4.
- [x] Step 4.5: SECURITY.md (private reporting, what counts, no audit yet); eight actions pinned by commit with `# vX.Y.Z`; Dependabot for GitHub Actions. Private vulnerability reporting turned on (Mark said yes). Committed a8b51cb.
- [x] Step 4.6: ESLint 10 + typescript-eslint 8 recommendedTypeChecked; 179 findings: require-await (131) off by design; fixed the rest: async event-listener callbacks in two doc snippets and the interop server, fake fetches stringifying a Request, JSON.parse any in tests and the demo (now the real EvidenceBundleSchema), fast-check asserts awaited, a test `let` replaced with vi.fn, an unused import. `pnpm lint` in CI and in the commit gate. Committed 393665f.
- [x] Step 4.R1 (external review, 2026-12-25): POSIX `writeIntegration` assigns `treeState` after `writeTreeState`. Tests: failed tree write keeps the old size, a held write hides the new size, an appender never publishes the unstored size and the log reopens. Model test gained a failing-tree-write session; with the bug restored all 4 POSIX seeds fail. Committed 17b5da7.
- [x] Step 4.R2: `createLeasedDriver({ renewInterval })` renews on a timer; any failed renewal marks the lease lost and every write rejects with "lost the single-writer lease" (cause attached); close stops the timer. ADR 8 amended. AWS test now expects DynamoDB's error as the cause. Committed 0e199be.
- [x] Step 4.R3: fetcher and witness client `redirect: "error"` (witness client reports a 3xx without its body); serveNode answers 500 or drops the connection when a handler rejects; witness handler returns 500 "internal error" and calls onError; log handler strips HEAD bodies and sets content-length. Witness gained @tessellog/http as a dev dependency for its serveNode test. Committed e281612.
- [x] Fix (Mark): object-store README's API line now shows `renewInterval`; README and operations guide say turning `keepPartialTiles` off later doesn't delete partials already skipped (pinned by a test).
- [x] Step 5.1: faultyDriver `land-then-fail`/`land-then-crash`; model test uses them and adds a random seed per run (TESSELLOG_MODEL_SEED to replay); new damage-at-rest model (POSIX) with an independent oracle (signed roots must equal the acknowledged entries; no index acknowledged twice), enabled for flip-tile, flip-bundle and delete-checkpoint. With rewrite-tree and deleting/emptying the newest batch enabled, 11 of 13 seeds fail (C1, C2): those kinds are switched on by steps 5.2 and 5.3. Vitest and ESLint now skip `.claude/` (the reviewers' worktrees had added 620 files to full runs). Committed f7b10d7.
- [x] Step 5.2a: NoteSigner gains optional `verifier`; key-based and KMS signers carry it; appender `logVerifier` (defaults to signer.verifier, required otherwise, must match the signer's key); requireNotBehind and the publisher open the stored checkpoint with it. Damage model gains unsigned-empty-checkpoint. Committed ffd9f46.
- [x] Step 5.2b: `requireTilesReproduce` shared by integrator and publisher; the publisher runs it before every signature. Damage model gains rewrite-tree: 13/13 seeds pass, 7/13 fail with the check removed. Committed 9c94fe2.
- [x] Step 5.2c: a new empty log publishes its empty checkpoint before integrating (integrator start-up check calls publishing.publishNow); the publisher refuses entries without a stored checkpoint unless `firstPublication: true`. Tests that relied on the first publish waiting for the interval were updated (appending, publishing, GC, status, witnessing, migration, audit-trail). Committed 4c559c3.
- [x] Step 5.3a (Mark: accept old batches, checking what exists): POSIX batch files keep their index names and gain a header (magic TLB1, count, SHA-256 of the entries); headerless files read as before; empty batch corrupt; `.state/next` written after each batch; next = max(last batch end, .state/next, tree size); hidden files ignored, other names refused; sequence([]) writes nothing. Header in the file, not the name, so a retried write overwrites. POSIX check guards against damage, not a writer who can rewrite the folder (hash not keyed). Damage model: all kinds on, 13/13 pass. Cost: ~8% POSIX throughput (sequence 20 → 35 ms); bench refresh before release. Committed a0446a4.
- [x] Step 5.3b: shared `decodeSequencedBatch`/`payloadHash` in driver-object-store; DynamoDB items gain `hash` (S); D1 gains a nullable `hash` column (added on open via pragma_table_info + ALTER TABLE); reads check count and, when present, hash. describePayloadCoordinator gains empty, substituted and extended payloads. The cloud reviewer's reproductions now end in refusal (no signature). Committed 65d8847.
- [x] Step 5.4: appender re-checks shutdown inside the dedup callback, with no await before batch.add; POSIX and leased drivers refuse writes after close. The POSIX reviewer's end-to-end race test passes. Committed b1873bf.
- [x] CI fix (88b86e8): witness→http dev dependency made a build cycle (pack-smoke ERR_PNPM_TASK_CYCLE); the serveNode witness test moved to http; interop/migrate-log.ts passes firstPublication. CI had been red since e281612. CLAUDE.md now says when to run pack-smoke and interop.
- [x] Step 5.5: on a failed writeCheckpoint, read storage; if it holds exactly the checkpoint just written, adopt it and report the error to onError; otherwise rethrow. The POSIX reviewer's directory-sync reproduction passes. Committed 9ee64da.
- [x] Step 5.6: bundleEntries takes readTile; the partial bundle's entries must hash to the verified level-0 partial tile before extension. Committed 5eb5918.
- [x] Step 5.7: serveNode builds the Request inside the promise chain; a failure to build it answers 400 (not reported to onError) and resumes the body. Reviewer's child-process crash test passes. Committed fbc10aa.
- [x] Step 5.8: CheckpointStore.save(signed, replaces) → boolean (compare-and-swap); client re-checks up to 3 times when the store moved; monitor reports a change during a poll; file store locks with <path>.lock (stale after 30 s); browser snippet checks and sets. The client reviewer's race test passes. Committed b574018.
- [x] Step 5.9: verifyDownload requires `project` (CLI --project on verify); createReleaseWatcher drops `project` and alerts on any unpublished manifest signed with the key, naming its project (CLI watch drops --project). Committed 2a01d7e.
- [x] Step 5.10a: lock.ts keeps a private set of lock paths this process holds (ADR 4 amendment); our own PID counts as live only if the path is in it. Committed bdf5dbf.
- [x] Step 5.10b (cf71bf0): LeaseLostError (appender, re-exported by driver-object-store), thrown by the DynamoDB and D1 leases on another owner; createLeasedDriver takes leaseDuration/clock/onError (renewInterval removed before release); transient renewal failures go to onError and are retried; writes stop after leaseDuration with no successful renewal. ADR 8 amendment and the unreleased 4.R2 changeset revised.
- [x] Step 5.11 (f8b3bad): JsonValueSchema refuses __proto__ keys (zod silently dropped them, so sealEvent committed to a record without them) and self-containing values (z.json() accepted cycles); sealEvent throws a RangeError naming the issues. The CLI help check ignores arguments after --. Migration refuses a source bundle shorter than its width before sequencing it.
- [x] Step 5.12 (0544a11): policy refuses colliding {name, keyId} witnesses (reviewer's seeds seed-163716/seed-184117, ID fc214f96); POSIX antispam ignores hidden files and refuses others; .state/gc parsed strictly and checked against upToSize in POSIX and object store, reported after clearing sequencing state (not at open); partial bundles collected at the driver's entriesPath (core helpers take it; memory, POSIX, object store); static-CT encoders range-check timestamp, issuer key hash and length prefixes, validateEntry refuses empty certificates, proveInclusion returns a Result when leafHash throws; audit D (record clears pending when add rejects), E (verified message says when a session is open); file evidence store writes temp+sync+rename/link and syncs directories.
- [x] Step 5.13 (7bd1034): restore rule is "not older than the last integration" (H5); static-CT fields the leaf hash doesn't cover (M3); largest batch (268 MB default, 1 GiB static-CT); no stale-checkpoint signal, and checkpointRepublishInterval only shows liveness through witness cosignatures; monitor needs its own trust store (checked: a shared store reports no entries); what a monitor catches and doesn't.
- [x] Step 6.1: one `.state/gc` format (`3\n`) written by `formatCollectedSize` and read strictly by `parseCollectedSize` in the appender; Mark: break things now rather than keep compatibility, since nothing uses the library yet.
- [x] Step 6.2: `TreeStateChangedError` and `CheckpointChangedError` in the appender, thrown by all three drivers, checked by name in the conformance suite.
- [x] Step 6.3: `storeBatchPayload`/`readStoredBatch` in driver-object-store shared by DynamoDB and D1.
- [x] Step 6.3b: batch hashes required (DynamoDB item, D1 NOT NULL without ALTER, POSIX header); pre-5.3 batches refused.
- [x] Step 6.4: `reportVerdict` (cli/src/verdicts.ts) used by audit, release verify and proof verify.
- [x] Step 6.5: core `noteText` (last blank line); witness cosigns the verified text; witness client and trust store use noteText.
- [x] Step 6.6: `encodeUint64`/`decodeUint64` (cosignatures, ML-DSA, RFC 6962), `encodeKeyPair` and `SEED_BYTES` (note, Ed25519 and ML-DSA keys).
- [x] Step 6.7: `publish` reads as the ADR 15 sequence (`anchorFor`, `signAndWitness`, `store`).
- [x] Step 6.8: `startLeaseKeeper` (renewal, loss, expiry, release) separate from `createLeasedDriver`'s wiring.
- [x] Step 6.9: the audit recorder's `addPending` and `completePending`.
- [x] Step 6.10: `auditEvidence` reads as `checkEvents`, `sessionProblems`, `verifiedMessage`.
- [x] Step 6.11: client `openTrusted`, `allOrFirstFailure`, `bundleEntries` and `provenOneByOne`.
- [x] Step 6.12: client `resultOf` replaces `failureFrom`, `attempt` and inline conversions; two tests for missing tiles during a bundle check.
- [x] Step 6.13: one `Hashes` type (merkle.ts), tlog-proof's `ProofLines`, no `WIDTH` alias.
- [x] Step 6.14: core `equalBytes` and `fromHex`; the CLI's one `valueOf`; `leafHashFrom` returns a Result.
- [x] Step 6.15: POSIX `batchEnd`, `resumedNextIndex`, `removeIntegratedBatches` and `removeFilledPartials`.
- [x] Step 6.16: trust checks without double tests, ALARM handling in `keepPolling`, HTTP `allowing`.
- [x] Step 7.1: root `CHANGELOG.md` merged from the package changelogs by `scripts/release-notes` (`pnpm changelog`), with a drift test.
- [x] Step 7.2: `release.yml` rewrites `CHANGELOG.md` and creates the GitHub Release `v<version>`; docs updated.

## To do at the end of phase 1

- (done in 1.12) Performance refresh.

## Blockers

None.

## Next action

Phase 7 is done. Next: 4.7 (release 0.11.0, after the signer-aws-kms placeholder publish), the performance refresh, merging LEARNINGS, and removing the planning docs and reviewer worktrees.
