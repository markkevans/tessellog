# @tessellog/client

[Documentation](https://markkevans.github.io/tessellog/) · [API reference](https://markkevans.github.io/tessellog/api/@tessellog/client/)

Part of [tessellog](https://markkevans.github.io/tessellog/), a TypeScript library for transparency logs. New to transparency logs? Start with the [Overview](https://markkevans.github.io/tessellog/guides/concepts).

Checks a transparency log **without trusting the server it comes from**. It checks:
- that the log's signed summary (its *checkpoint*) is signed by the log's key, and optionally countersigned by enough independent witnesses;
- that a record is in the log (an *inclusion proof*);
- that the log only grew since you last looked (a *consistency proof*);
- every record, when you read the whole log.

It reads any log in the standard [C2SP tlog-tiles](https://c2sp.org/tlog-tiles) format, not just tessellog's, and runs in browsers. `@tessellog/client/node` adds reading a log from a folder on disk. [Verifying and monitoring](https://markkevans.github.io/tessellog/guides/verifying) explains how to use it.

```sh
npm install @tessellog/client @tessellog/core
```

<!-- snippet: client/verify-over-http.ts -->
```ts
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import { createFileCheckpointStore } from "@tessellog/client/node";
import { verifierFromKey } from "@tessellog/core";

const client = createLogClient({
  fetcher: createHttpFetcher({ baseUrl: "https://log.example.com/" }),
  logVerifier: verifierFromKey("example.com/my-log+afda4ace+AcOem5yfbPSq9fNpNGwfDJ+fU8XvGDaJweXRm65tp4RB"),
  trustStore: createFileCheckpointStore({ path: "trusted-checkpoint" }),
});

export const checkEntry = (entry: Uint8Array, index: bigint) => client.verifyEntry({ entry, index });
```

## API

- `createLogClient({ fetcher, logVerifier, origin?, otherVerifiers?, witnessPolicy?, layout?, trustStore? })` returns these methods. `origin` defaults to the verifier key's name.
  - `verifyEntry({ entry, index })`, every check in one call: the latest checkpoint, then that the entry is at that index
  - `latestCheckpoint()`
  - `proveInclusion({ entry, index, checkpoint })`
  - `checkConsistency(older, newer)`
  - `entries({ checkpoint, from?, to? })`, an async iterable of proved entries
  - `checkLog()`, the latest checkpoint, then every entry bundle and tile of the log rebuilt and compared with what the log serves
- `createTlogProofMaker(options)` from `@tessellog/client/experimental` takes the same options as `createLogClient`. Its `make({ index, extra? })` gives an offline [tlog proof](https://c2sp.org/tlog-proof) for an entry in the latest checkpoint, checked as `latestCheckpoint` checks it, and `makeAll({ indices, extra? })` gives proofs of several entries against one checkpoint. The spec is a draft, so this may change in a minor release.
- `createHttpFetcher({ baseUrl, fetch?, layout? })` fetches over HTTP.
- `createFileFetcher({ root, layout? })` from `@tessellog/client/node` reads a directory.
- `trustStore` remembers the last checkpoint the client trusted, and refuses any later checkpoint that rewrites its history. Use `createFileCheckpointStore({ path })` from `@tessellog/client/node`, `createMemoryCheckpointStore()`, or your own `{ load, save }`. See [Remembering what you trusted](https://markkevans.github.io/tessellog/guides/verifying#remembering-what-you-trusted).
- `tlogTilesClientLayout` is the default layout. Pass `staticCtLayout` from `@tessellog/static-ct` to read static-CT logs.

Every method returns a `Result`, so a misbehaving log produces evidence, not an exception. Both fetchers fall back to full tiles when partial tiles have been garbage-collected.

Guide: [verifying and monitoring logs](https://github.com/markkevans/tessellog/blob/main/docs/guides/verifying.md).

## Licence

Apache-2.0. Part of [tessellog](https://github.com/markkevans/tessellog), a TypeScript port of [Tessera](https://github.com/transparency-dev/tessera). See NOTICE for attribution.
