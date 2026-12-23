# @tessellog/witness

[Documentation](https://markkevans.github.io/tessellog/) · [API reference](https://markkevans.github.io/tessellog/api/@tessellog/witness/)

tessellog is a TypeScript library for **transparency logs**: public lists of records that can only grow, and that anyone can check for themselves. New to them? Read the [Overview](https://markkevans.github.io/tessellog/guides/concepts) and the [glossary](https://markkevans.github.io/tessellog/guides/glossary).

Runs a **witness**: an independent service that countersigns a log's checkpoints, but only after checking that the log has only grown since the last checkpoint it saw. Clients that require witnesses' signatures know the log can't show different people different histories. [Witnesses and split views](https://markkevans.github.io/tessellog/guides/witnesses-and-split-views) explains why.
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

- `createWitness({ cosigners, logs, store, onError? })` returns `{ handle }`, a fetch-style handler for `POST …/add-checkpoint`. It answers 400, 404, 403, 409 or 422 exactly as the spec orders. If it cannot cosign, it answers 500 `internal error` and passes the cause to `onError` (default `console.error`).
- `createWitnessClient({ url, verifier, fetch? })` submits checkpoints with consistency proofs, retries once after a 409, and returns only verified cosignatures.
- `createMemoryWitnessStore()` is for tests. For production, use `openPosixWitnessStore` from `@tessellog/driver-posix`, or your own `WitnessStore` checked with `describeWitnessStore`.

The witness cosigns only after an atomic compare-and-swap on its store, so racing submissions can't both win.

Guide: [witnessing](https://github.com/markkevans/tessellog/blob/main/docs/guides/witnessing.md). Command line: [`tessellog witness`](https://markkevans.github.io/tessellog/guides/cli#running-a-witness).

## Licence

Apache-2.0. Part of [tessellog](https://github.com/markkevans/tessellog), a TypeScript port of [Tessera](https://github.com/transparency-dev/tessera). See NOTICE for attribution.
