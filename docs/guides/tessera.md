# Tessera and Go

tessellog is a TypeScript port of [Tessera](https://github.com/transparency-dev/tessera), the Go library for tile-based transparency logs. It follows Tessera's concepts, lifecycle and storage layout, and the two work with each other's logs. This page covers that relationship. The rest of the docs describe tessellog on its own.

tessellog is an independent project. It is **not** affiliated with or endorsed by the Tessera authors or the transparency-dev project. If you're deploying in Go, use Tessera itself. Attribution is in [NOTICE](../../NOTICE).

## Interoperability

The interop script ([`interop/run.sh`](../../interop/run.sh)) checks tessellog against Tessera v1.0.4 in both directions, and CI runs it on every push. It covers these cases.

- **Logs.** Tessera's Go client verifies logs that tessellog writes, and tessellog's client verifies logs that Tessera writes. The two `posix-oneshot` tools can take turns on the same log.
- **Migration.** tessellog migrates in a log written by Tessera's `posix-oneshot` and appends to it. Tessera's client then verifies the result.
- **Witnessing.** tessellog's witness cosigns a Tessera log's checkpoints over HTTP, and tessellog's client checks the quorum. Go's `formats/note` verifies tessellog's cosignatures.
- **Static CT.** Tessera's `ctonly` produces byte-identical `TileLeaf`s for every entry tessellog writes, and Tessera's client verifies the log. tessellog's client verifies a static-CT log written by Tessera's CT appender.
- **Offline proofs (experimental).** Go's `transparency-dev/formats/proof` and torchwood verify a tlog proof that tessellog makes for its witnessed log. tessellog verifies one that torchwood makes for Tessera's witnessed log.
- **Post-quantum witnesses.** Go's `formats` makes an ML-DSA-44 witness key and tessellog's witness cosigns with it. Go's `formats` and torchwood then verify the cosignatures, and a tlog proof that requires them. Tessera v1.0.4 doesn't accept ML-DSA-44 witness keys, so this case is checked against `formats` and torchwood instead.
- **Keys.** `generateNoteKey` gives the same output as Go's `note.GenerateKey`, pinned to Go's published vector. Tessera signs a log with a key from tessellog's `keygen`. `rfc6962VerifierKey` formats keys exactly as Go's `RFC6962VerifierString` does.

## Coming from Tessera

| Tessera (Go) | tessellog (TypeScript) |
|---|---|
| `tessera.NewAppender(ctx, driver, opts)` | `createAppender({ driver, signer, ... })` |
| `appender.Add(ctx, entry)()` | `await appender.add(entry)` returns `{ index, isDup }` |
| `tessera.NewPublicationAwaiter` / `Await` | `await appender.awaitPublication(index)` |
| `WithCheckpointSigner(s, additional...)` | `signer`, `additionalSigners` |
| `WithBatching(size, age)` | `batching: { writeAtSize, writeAtAge }` |
| `WithCheckpointInterval` | `checkpointInterval` (ms) |
| `WithCheckpointRepublishInterval` | `checkpointRepublishInterval` (ms) |
| `WithPushback(n)` | `pushback: { maxOutstanding }` |
| `WithAntispam(n, persistent)` | `antispam: { inMemoryEntries, store }` |
| `WithWitnessPolicy(policy, opts)` (or the deprecated `WithWitnesses`) | `witnessing: { policy, timeout, failOpen }` |
| `WithGarbageCollectionInterval` | `garbageCollection: { interval }` |
| `WithCTLayout()` | `layout: staticCtLayout` plus the driver's `entriesPath: staticCtEntriesPath` |
| `tessera.NewMigrationTarget` | `createMigrationTarget({ driver, antispam?, layout? })` |
| `tessera.NewLogReader` | `createLogReader({ driver })`, or `appender.reader` |
| `posix.New`, `aws.New`, `gcp.New` | `openPosixDriver`, `openAwsDriver`, `openCloudflareDriver` (no GCP yet) |
| `client.NewProofBuilder`, `client.FetchCheckpoint` | `createLogClient({ fetcher, origin, logVerifier })` |

Tessera calls a log that has been shut down and is now only read the quiescent lifecycle. [Operating a log](./operations.md#freezing-a-log) explains how to freeze one.

## Where tessellog differs

tessellog behaves like Tessera and its Go dependencies except in these ways.

- It follows the C2SP specs where they are stricter than Go ([ADR 1](../adr/0001-stricter-than-go-where-c2sp-is-stricter.md)). It refuses checkpoints with non-canonical sizes, with root hashes that aren't 32 bytes, or with blank extension lines. It also refuses notes with non-canonical base64. Go accepts all of these. tessellog never produces output that Go rejects.
- It allows only one writer at a time. Tessera lets several copies of a writer run against one log, for availability. tessellog drivers allow exactly one and refuse a second ([drivers](./drivers.md#one-writer-at-a-time)). If the writer crashes, another can take over once its lease runs out.
- It refuses Ed25519 verifier keys of small order or with a torsion component, which Go accepts, and signatures whose R has a torsion component, which Go refuses but a cofactored check would accept ([ADR 12](../adr/0012-refuse-small-order-ed25519-keys.md)). No honest key or signature is affected.

Indices and sizes are `bigint`, because they are uint64 on the wire. Parsing untrusted input returns a `Result<T>` rather than Go's `(value, error)` pair.
