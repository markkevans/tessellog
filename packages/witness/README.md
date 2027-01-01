# @tessellog/witness

[Documentation](https://markkevans.github.io/tessellog/) · [API reference](https://markkevans.github.io/tessellog/api/@tessellog/witness/)

Part of [tessellog](https://markkevans.github.io/tessellog/), a TypeScript library for transparency logs. New to transparency logs? Start with the [Overview](https://markkevans.github.io/tessellog/guides/concepts).

Runs a **witness**: an independent service that countersigns a log's checkpoints, but only after checking that the log has grown without changing since the last checkpoint it saw. Unless the witnesses all collude, clients that require their signatures know the log isn't showing different people different histories. [Witnesses and split views](https://markkevans.github.io/tessellog/guides/witnesses-and-split-views) explains why.
- It countersigns with ML-DSA-44 (designed to resist future quantum computers, and recommended for new witnesses) or Ed25519 `cosignature/v1`, whichever key it is given.
- It follows the [C2SP tlog-witness](https://c2sp.org/tlog-witness) standard, so any compatible log can use it.

It also provides the client a log uses to ask witnesses for their signatures. [Witnessing](https://markkevans.github.io/tessellog/guides/witnessing) explains both.

```sh
npm install @tessellog/witness @tessellog/core
```

<!-- snippet: witnessing/witness.ts -->
```ts
import { parseCosignerKey, parseVerifierKey } from "@tessellog/core";
import { openPosixWitnessStore } from "@tessellog/driver-posix";
import { serveNode } from "@tessellog/http/node";
import { createWitness } from "@tessellog/witness";

const cosigner = parseCosignerKey(process.env["WITNESS_PRIVATE_KEY"] ?? "");
const log = parseVerifierKey("example.com/my-log+afda4ace+AcOem5yfbPSq9fNpNGwfDJ+fU8XvGDaJweXRm65tp4RB");
if (!cosigner.ok || !log.ok) throw new Error("bad witness configuration");

const witness = createWitness({
  cosigners: [cosigner.value],
  logs: [{ origin: log.value.name, verifiers: [log.value] }],
  store: await openPosixWitnessStore({ root: "./witness-state" }),
});

await serveNode({ handler: witness.handle, port: 2025, host: "0.0.0.0", onError: console.error });
```

## API

- `createWitness({ cosigners, logs, store, onError?, maxRequestBytes? })` returns `{ handle }`, a fetch-style handler for `POST …/add-checkpoint`. It answers 400, 404, 403, 409 or 422 exactly as the spec orders, and 413 for a body larger than `maxRequestBytes` (1 MiB by default). If it cannot cosign, it answers 500 `internal error` and passes the cause to `onError` (default `console.error`).
- `createSubtreeSigner({ cosigners, logs, onError?, maxRequestBytes? })`, from `@tessellog/witness/experimental`, serves `POST …/sign-subtree` (tlog-witness v1.1.0) with ML-DSA-44 keys from `parseSubtreeCosignerKey`, signing a subtree `[start, end)` of a checkpoint they cosigned once its subtree consistency proof checks out. Mount it beside the witness. `createSubtreeSigningClient({ url, verifier, fetch?, maxReplyBytes? })` asks for one: `signSubtree({ start, end, hash, proof, checkpoint }, { signal })` returns the raw signature once it verifies.
- `createWitnessClient({ url, verifier, fetch?, maxReplyBytes? })` submits checkpoints with consistency proofs, retries once after a 409, and returns only verified cosignatures. It refuses a reply larger than `maxReplyBytes` (256 KiB by default), and `addCheckpoint(submission, { signal })` cancels the request when the signal fires. The appender passes a signal that fires at its witness timeout.
- `createMirror({ cosigners, logs, store, onError?, maxRequestBytes? })`, from `@tessellog/witness/experimental`, runs a [C2SP tlog-mirror](https://c2sp.org/tlog-mirror): a cosigner that keeps its own copy of each log. `POST …/add-checkpoint` moves its pending checkpoint forward without cosigning, and `POST …/add-entries` takes the entries in packages, checking each against the checkpoint before storing it. Once it holds every entry, it checks that its tiles reproduce the checkpoint's root, then cosigns. Its 409 and 202 replies carry a ticket that lets a client finish an upload after the pending checkpoint moves on, and it accepts gzip-compressed uploads. It serves each copy under `…/<SHA-256 of the origin, hex>/` (`checkpoint` and `tile/…`). `createMemoryMirrorStore()` holds a mirror in memory.
- `startMirroring({ mirrors, files, fetch?, onError? })`, also from `/experimental`, pushes a log to its mirrors. Give the appender its `published` as `onPublished`, and `files` anything with `readTile` and `readEntryBundle`, such as the log's driver. Each mirror gets one push at a time, and one that falls behind gets only the newest checkpoint. It checks each entry bundle it reads, as the appender does. Failures go to `onError`, and `stop()`, after the appender shuts down, abandons a push in progress.
- `createMirrorClient({ url, verifier, fetch?, maxReplyBytes? })`, also from `/experimental`, pushes a log to a mirror. `mirror(submission, { signal })` sends the checkpoint, then streams the entries the mirror lacks, at most 32 packages per request, resuming from the next entry and ticket in each 409 or 202 until the mirror cosigns. It compresses uploads with gzip once the mirror has said it accepts them, gives up after three replies in a row that take no entries, and returns only a verified cosignature. A submission adds `entries(start, end)` and `subtreeProof(start, end)` to what a witness needs. If reading the log's own entries fails, `mirror` rejects with that error.
- `createMemoryWitnessStore()` is for tests. For production, use `openPosixWitnessStore` from `@tessellog/driver-posix`, or your own `WitnessStore` checked with `describeWitnessStore`.

The witness cosigns only after an atomic compare-and-swap on its store, so racing submissions can't both win.

Guide: [witnessing](https://github.com/markkevans/tessellog/blob/main/docs/guides/witnessing.md). Command line: [`tessellog witness`](https://markkevans.github.io/tessellog/guides/cli#running-a-witness).

## Licence

Apache-2.0. Part of [tessellog](https://github.com/markkevans/tessellog), a TypeScript port of [Tessera](https://github.com/transparency-dev/tessera). See NOTICE for attribution.
