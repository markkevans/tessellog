# Antispam and deduplication

Without antispam, adding the same entry twice gives it two positions in the log (two *indices*). That is often fine, but in a log that anyone can write to, or whose clients retry, duplicates waste space, and someone could use them to bloat the log. With antispam, a repeated entry gets back the index it already has.

## Turning it on

<!-- snippet: antispam/deduplicate.ts -->
```ts
import { createAppender } from "@tessellog/appender";
import type { NoteSigner } from "@tessellog/core";
import { openPosixAntispamStore, openPosixDriver } from "@tessellog/driver-posix";

export const deduplicatingAppender = async (signer: NoteSigner) => {
  const driver = await openPosixDriver({ root: "./my-log" });
  const appender = createAppender({
    driver,
    signer,
    antispam: {
      inMemoryEntries: 256 * 1024,
      store: await openPosixAntispamStore({ root: "./my-log-antispam" }),
    },
  });

  const entry = new TextEncoder().encode("the same thing twice");
  const first = await appender.add(entry);
  const second = await appender.add(entry);
  console.log(first.index === second.index, second.isDup);
  return appender;
};
```

A duplicate resolves with the original index and `isDup: true`. It isn't sequenced again.

## How it works

Antispam is layered and best-effort ([ADR 6](../adr/0006-layered-best-effort-antispam.md)):

1. The first layer is in memory. It keeps a bounded index of recently added entries, sized by `inMemoryEntries` (262,144 by default). It catches retries and bursts without any I/O. `antispam: {}` turns on this layer alone.
2. The second layer is an optional, persistent `AntispamStore` that remembers every integrated entry. A background task called the **follower** reads newly integrated bundles and records each entry's identity and index. The store knows only the entries the follower has reached. A duplicate that arrives moments after the original may still get a new index, which is why antispam is best-effort.

If the follower falls more than `pushbackThreshold` entries (2,048) behind the tree, `add` throws `PushbackAntispamError` until it catches up.

The layout decides an entry's **identity**. For tlog-tiles it is the SHA-256 of the entry. For static CT it is the SHA-256 of the certificate, or of the precertificate for a precert entry. A certificate resubmitted with a new timestamp therefore still counts as a duplicate.

## Stores

| Store | Package |
|---|---|
| `createMemoryAntispamStore()` | `@tessellog/appender` (tests) |
| `openPosixAntispamStore({ root })` | `@tessellog/driver-posix` |
| `createDynamoAntispamStore({ client, table })` | `@tessellog/driver-aws` |
| `createD1AntispamStore({ db })` | `@tessellog/driver-cloudflare` |

Every store but the in-memory one opens asynchronously, so `await` it before giving it to the appender.

Your own store implements three methods:
- `lookup(identity)` returns the first index recorded for the identity.
- `record(entries, followedSize)` records new identities, keeps the first index for each, and moves progress forward.
- `followedSize()` reports progress.

Check it with `describeAntispamStore` from `@tessellog/driver-conformance`.

## Migration

`createMigrationTarget({ driver, antispam })` fills an antispam store while it copies a log in. The new log then deduplicates against the entries it inherited. See [Operating a log](./operations.md#migrating-a-log).
