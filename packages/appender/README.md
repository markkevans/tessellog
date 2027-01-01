# @tessellog/appender

[Documentation](https://markkevans.github.io/tessellog/) · [API reference](https://markkevans.github.io/tessellog/api/@tessellog/appender/)

Part of [tessellog](https://markkevans.github.io/tessellog/), a TypeScript library for transparency logs. New to transparency logs? Start with the [Overview](https://markkevans.github.io/tessellog/guides/concepts).

The part of tessellog that **adds records to a log**. For each record, it:
- gives it a permanent position (its *index*), and stores it safely before telling you;
- adds it to the log's tree of hashes in the background, and writes the files readers download;
- publishes a signed summary of the log (a *checkpoint*), optionally countersigned by independent *witnesses*.

It also refuses new records for a moment when it is overloaded (*pushback*), can skip records it has seen before (*antispam*), shuts down without losing anything, moves logs between storage, and deletes files that are no longer needed. [The life of an entry](https://markkevans.github.io/tessellog/guides/life-of-an-entry) explains each step. Where the log is stored is up to a *driver*, such as [`@tessellog/driver-posix`](https://www.npmjs.com/package/@tessellog/driver-posix).

```sh
npm install @tessellog/appender @tessellog/core
```

<!-- snippet: operations/shutdown.ts -->
```ts
import { createAppender, createLogReader } from "@tessellog/appender";
import type { NoteSigner } from "@tessellog/core";
import { openPosixDriver } from "@tessellog/driver-posix";

export const runUntilSignalled = async (signer: NoteSigner) => {
  const driver = await openPosixDriver({ root: "./my-log" });
  const appender = createAppender({
    driver,
    signer,
    batching: { writeAtSize: 256, writeAtAge: 250 },
    checkpointInterval: 1_000,
    garbageCollection: { interval: 60_000 },
    onError: (error) => console.error("background task failed", error),
  });

  const stop = async () => {
    await appender.shutdown();
    await driver.close();
  };
  process.once("SIGTERM", () => {
    stop().catch((error: unknown) => console.error("shutdown failed", error));
  });
  return appender;
};

export const freeze = async () => {
  const driver = await openPosixDriver({ root: "./my-log" });
  const reader = createLogReader({ driver });
  console.log(`frozen at ${await reader.integratedSize()} entries`);
  return reader;
};
```

## API

- `createAppender(options)` returns an `Appender` with these members:
  - `add(entry)` resolves with `{ index, isDup }` once the index is durable.
  - `awaitPublication(index)` resolves with the first published checkpoint that covers the index.
  - `status()` reports the integrated and published sizes, how many entries are waiting to be published, when the last checkpoint was written, the last background failure, and `healthy`, which is false while there has been a failure since the last checkpoint. See [What to watch](../../docs/guides/operations.md#what-to-watch).
  - `shutdown()`.
  - `reader`, which is also a client fetcher.
- `createLogReader({ driver })` gives read-only access to a log that has stopped growing.
- `createMigrationTarget({ driver, antispam?, layout? })` copies a log in from its entry bundles and checks the root.
- `createMemoryDriver()` and `createMemoryAntispamStore()` are for tests. The in-memory coordinator is in `@tessellog/driver-object-store`.
- `tlogTilesLayout`, the default `EntryLayout`.
- Errors: `PushbackError`, `PushbackAntispamError` and `EntryTooLargeError`.
- Types: `AppenderOptions` and `EntryLayout`.
- `@tessellog/appender/driver` holds what you implement to write your own driver or antispam store: `LogDriver` and its types, `AntispamStore` and `FollowedEntry`, and the errors a driver throws, `TreeStateChangedError` and `CheckpointChangedError`.

### Options

| Option | Default |
|---|---|
| `driver`, `signer` | required |
| `logVerifier` | `signer.verifier`; required for a signer without one. The appender trusts a stored checkpoint only if this key signed it. |
| `additionalSigners` | `[]`, all named like `signer` |
| `origin` | `signer.name` |
| `firstPublication` | `false`; set once after a migration, when the storage has entries but no checkpoint |
| `batching` | `{ writeAtSize: 256, writeAtAge: 250 }`. A batch starts being stored once `writeAtSize` entries are waiting or the oldest is `writeAtAge` ms old. Entries that arrive during a write join the next batch, so a batch can be larger than `writeAtSize`; `pushback.maxOutstanding` bounds it. |
| `checkpointInterval` / `checkpointRepublishInterval` | `10_000` / `600_000` ms |
| `pushback` | `{ maxOutstanding: 4096 }` |
| `antispam` | off; `{ inMemoryEntries: 262144, store?, pushbackThreshold: 2048 }` |
| `witnessing` | off; `{ policy, timeout: 1000, failOpen: false, fetch? }` |
| `mirroring` (experimental) | off; `{ mirrors: [{ url, verifier }], fetch? }`. After each publication the appender pushes the checkpoint and the entries each mirror lacks, one push per mirror at a time; a mirror that falls behind gets only the newest checkpoint. Failures go to `onError`, shutdown abandons a push in progress, and mirror cosignatures are not added to the published checkpoint. Needs the tlog-tiles layout. |
| `garbageCollection` | `{ interval: 60_000 }` |
| `layout` | `tlogTilesLayout` |
| `onError` | logs to the console |
| `errorRepeatInterval` | `300_000` (ms). A background failure that keeps happening is passed to `onError` once, then again only when its message changes, when it returns after a publication, or after this long. |

Guides: [concepts](https://github.com/markkevans/tessellog/blob/main/docs/guides/concepts.md), [operations](https://github.com/markkevans/tessellog/blob/main/docs/guides/operations.md), [antispam](https://github.com/markkevans/tessellog/blob/main/docs/guides/antispam.md) and [witnessing](https://github.com/markkevans/tessellog/blob/main/docs/guides/witnessing.md).

## Licence

Apache-2.0. Part of [tessellog](https://github.com/markkevans/tessellog), a TypeScript port of [Tessera](https://github.com/transparency-dev/tessera). See NOTICE for attribution.
