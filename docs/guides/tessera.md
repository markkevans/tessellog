# Tessera and Go

tessellog is a TypeScript port of [Tessera](https://github.com/transparency-dev/tessera), the Go library for tile-based transparency logs. It follows Tessera's concepts, lifecycle and storage layout, and the two interoperate. This page collects everything about that relationship. The rest of the docs describe tessellog on its own terms.

tessellog is an independent project. It is **not** affiliated with or endorsed by the Tessera authors or the transparency-dev project. For production Go deployments, use Tessera itself. Attribution is in [NOTICE](../../NOTICE).

## Interoperability

CI checks both directions against Tessera v1.0.4 on every push ([`interop/run.sh`](../../interop/run.sh)).

- **Logs.** Tessera's Go client verifies logs tessellog writes, and tessellog's client verifies logs Tessera writes. The two `posix-oneshot` tools can take turns on the same log.
- **Migration.** tessellog migrates in a log written by Tessera's `posix-oneshot`, appends to it, and Tessera's client verifies the result.
- **Witnessing.** A Tessera log is witnessed by tessellog's witness over HTTP, and tessellog's client checks the quorum. Go's `formats/note` verifies tessellog's cosignatures.
- **Static CT.** Tessera's `ctonly` produces byte-identical `TileLeaf`s for every entry tessellog writes, and Tessera's client verifies the log. tessellog's client verifies a static-CT log written by Tessera's CT appender.
- **Offline proofs (experimental).** Go's `transparency-dev/formats/proof` and torchwood verify a tlog proof tessellog makes for its witnessed log, and tessellog verifies one torchwood makes for Tessera's witnessed log.
- **Post-quantum witnesses.** Go's `formats` makes an ML-DSA-44 witness key, tessellog's witness cosigns with it, and Go's `formats` and torchwood verify the cosignatures and a tlog proof that requires them. Tessera v1.0.4 does not accept ML-DSA-44 witness keys, so this is checked against `formats` and torchwood rather than Tessera.
- **Keys.** `generateNoteKey` gives the same output as Go's `note.GenerateKey`, pinned to Go's published vector, and Tessera signs a log with a key from tessellog's `keygen`. `rfc6962VerifierKey` formats keys exactly as Go's `RFC6962VerifierString`.

## Coming from Tessera

| Tessera (Go) | tessellog (TypeScript) |
|---|---|
| `tessera.NewAppender(ctx, driver, opts)` | `createAppender({ driver, signer, ... })` |
| `appender.Add(ctx, entry)()` | `await appender.add(entry)` returns `{ index, isDup }` |
| `tessera.NewPublicationAwaiter` / `Await` | `await appender.awaitPublication(index)` |
| `WithCheckpointSigner(s, additional...)` | `signer`, `additionalSigners` |
| `WithBatching(size, age)` | `batching: { maxSize, maxAge }` |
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

A log that is shut down and then only read is what Tessera calls the quiescent lifecycle ([Operating a log](./operations.md#freezing-a-log)).

## Where tessellog differs

tessellog behaves like Tessera and its Go dependencies, except in these ways.

- **It follows the C2SP specs where they are stricter than Go** ([ADR 1](../adr/0001-stricter-than-go-where-c2sp-is-stricter.md)). It refuses checkpoints with non-canonical sizes, root hashes that are not 32 bytes and blank extension lines, and notes with non-canonical base64. Go accepts these. tessellog never produces output that Go rejects.
- **Only one writer at a time.** Tessera lets several copies of a writer run against one log, for availability. tessellog drivers allow exactly one, and refuse a second ([drivers](./drivers.md#one-writer-at-a-time)). If the writer crashes, another can take over once its lease runs out.
- **It refuses Ed25519 verifier keys of small order** ([ADR 12](../adr/0012-refuse-small-order-ed25519-keys.md)), which Go accepts. No honest key is affected.

Indices and sizes are `bigint`, since they are uint64 on the wire. Untrusted input comes back as `Result<T>` rather than Go's `(value, error)` pair.
