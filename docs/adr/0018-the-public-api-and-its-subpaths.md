# 18. The public API and its subpaths

- Status: accepted
- Date: 2027-01-01

## Context

Version 1.0 turns the public API into a promise: after it, removing or changing anything a package exports needs a major version. Before 1.0 the fourteen packages exported about 340 names, and every one would have been covered by that promise.

A review counted where each export is used: in the guides, the package READMEs, the examples, interop and the benchmarks, and in other tessellog packages. It found three problems.

- **Plumbing in the public API.** About twenty exports are used only by other tessellog packages, and nothing documents them. `readCapped` in core is one: the client, the HTTP handler and the witness share it, so core exports it, and TypeDoc lists it beside `verifyInclusion`. Three exports (`partialBundlesPrefix`, `partialTilesPrefix` and `sameKey`) are used nowhere.
- **Experimental features look stable.** Offline proofs, mirrors and subtree proofs follow draft standards and may change in a minor release. Only the guides say so. `verifyTlogProof` is imported from `@tessellog/core` exactly as `verifyInclusion` is, and `LogClient.tlogProof` is a method on an object that is otherwise stable. The code has no comments, so a TSDoc `@experimental` tag can't carry the warning.
- **Mixed audiences.** The appender serves people running a log and people writing a storage driver from one entry point, so a breaking change to the driver contract looks like any other change. Some names have two homes: `driver-object-store` re-exports six of the appender's, and both core and the appender export `BundleAddress`.

## Decision

**What an import path promises.** The subpath a name is imported from says what is promised about it.

| Subpath | What it holds | What it promises |
|---|---|---|
| `.` (the package name) | the API for the package's users | semantic versioning: a breaking change needs a major version |
| `/driver` (appender only) | what a storage driver implements | semantic versioning, as `.` |
| `/node`, `/strands` | the parts that need Node.js, or an optional framework | semantic versioning, as `.` |
| `/experimental` | features that follow a draft standard | may change in any minor release |
| `/internal` | helpers shared between tessellog's own packages | nothing: may change in any release |

**`/internal`** is safe for tessellog's own use because published packages depend on each other at exact versions: `@tessellog/client` 0.13.2 depends on `@tessellog/core` 0.13.2, not `^0.13.2`. A package and the `/internal` it uses always come from the same release. Anyone else can still import it, but the path says it is unsupported. TypeDoc leaves it out of the API reference.

It takes the exports that only tessellog's packages use and that nobody outside plausibly needs:
- from core: `readCapped`, `splitLengthPrefixed`, `messageOf`, `equalBytes`, `TILE_WIDTH_BIGINT`, `bundleWidth`, `parseTilePath`, `rootFromTiles`, `rootFromTilesAndLeaves`, `verifyGrowthFromTiles`, `witnessPolicyProblem` and `quorumWitnesses`;
- from the appender: `sameContent`, `createIdentityIndex`, `formatCollectedSize`, `parseCollectedSize`, `encodeBatchPayload` and `decodeBatchPayload`.

Names that only their own package uses are no longer exported at all, and need no `/internal`:
- from audit-trail: the sealing steps and the format's constants and schemas (`sealEvent`, `openSealedEvent`, `commitmentTo`, `DOMAIN`, `canonicalJson`, `JsonValueSchema`, `AuditEventSchema`, `SessionIdSchema`, `EVIDENCE_FORMAT` and `SESSION_CLOSED`). The recorder and the evidence functions cover every documented use, and the evidence format is written down in the docs so that it can be checked without the code;
- from cli: `runCli`. The `tessellog` command and its tests import it from inside the package, and the command line is the supported interface.

Some exports are used only by tessellog's packages today, but outsiders need them, so they stay public: `verifyGrowth` (for anyone writing a monitor), `noteText`, and `createRFC6962SignerFrom` and `ed25519VerifierKey` (for anyone writing a signer for a key held elsewhere). The three unused exports are removed.

**`/experimental`** holds every feature that follows a draft standard, so that importing from it is how a user accepts that it may change:
- from core: `formatTlogProof`, `parseTlogProof`, `verifyTlogProof`, the subtree consistency proofs (`isValidSubtree`, `subtreeConsistencyProof`, `subtreeConsistencyProofFromTiles` and `verifySubtreeConsistency`) and the subtree cosigner keys (`parseSubtreeCosignerKey` and `parseSubtreeVerifierKey`);
- from witness: `createMirror`, `createMirrorClient`, `createMemoryMirrorStore` and `MirrorStore`;
- `openPosixMirrorStore` from driver-posix, and `describeMirrorStore` from driver-conformance;
- from audit-trail: `exportSession`, `auditEvidence` and the evidence bundle's type and schema;
- from cli: the release library (`publishRelease`, `verifyDownload`, `createReleaseWatcher`, `formatManifest`, `parseManifest`, `describeArtifact` and `MANIFEST_FORMAT`).

Experimental methods and options come off the stable objects too, so that nothing reachable without `/experimental` can change in a minor release:
- `LogClient.tlogProof` and `tlogProofs` become `createTlogProofMaker` in `@tessellog/client/experimental`, which takes the same options as a client and makes one proof (`make`) or several against one checkpoint (`makeAll`);
- the witness's `sign-subtree` becomes a separate handler, and `signSubtree` leaves `WitnessClient` for a client of its own;
- the appender's `mirroring` option moves out, so that pushing to mirrors is set up from `@tessellog/witness/experimental`.

When a draft standard is tagged, its features move to the main entry point in a minor release, and `/experimental` keeps re-exporting them until the next minor release after that.

**`@tessellog/appender/driver`** holds the contract a storage driver implements: `LogDriver` and the types it uses (`TreeState`, `SequencedBatch`, `IntegrationUpdate` and `EntryBundle`), `AntispamStore` and `FollowedEntry`, and the errors a driver throws (`TreeStateChangedError` and `CheckpointChangedError`). The rule is: a name you only pass to tessellog stays in `.`; a name you implement goes in `/driver`. So `createMemoryDriver` and `createMemoryAntispamStore` stay in `.`. A change to `/driver` is a breaking change for every third-party driver, and the import path makes that visible in a diff.

**One home per name.** Each name is exported from one package:
- `BundleAddress` from core;
- `ObjectStore`, `Coordinator`, `Lease`, `LeaseLostError` and `createMemoryCoordinator` from driver-object-store, the package for people who implement them.

**New exports.** A new name starts in `/internal` unless a guide, a README or an example uses it. Types that a public function takes or returns are public with it.

## Consequences

- The changes are breaking, and ship together in 0.14.0, with `UPGRADING.md` listing each moved name and its new import path.
- Each package's main entry point means one thing: stable under semantic versioning. The guides no longer have to say which functions are experimental, because the import path says it.
- A stability page in the guides lists every subpath of every package and its promise.
- TypeDoc documents `.`, `/driver`, `/node`, `/strands` and `/experimental`, the last under its own heading, and leaves out `/internal`.
- Every package with new subpaths adds them to both `exports` and `publishConfig.exports`, and pack-smoke type-checks them as installed.
- The experimental proof maker needs the client's checkpoint checks. It either repeats the setup or uses a small hook the client exposes for it. That, and moving mirroring out of the appender, are designed in their own pull requests.
