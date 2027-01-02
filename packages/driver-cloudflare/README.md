# @tessellog/driver-cloudflare

[Documentation](https://markkevans.github.io/tessellog/) · [API reference](https://markkevans.github.io/tessellog/api/@tessellog/driver-cloudflare/)

Part of [tessellog](https://markkevans.github.io/tessellog/), a TypeScript library for transparency logs. New to transparency logs? Start with the [Overview](https://markkevans.github.io/tessellog/guides/concepts).

Stores a tessellog log on **Cloudflare**:
- **R2** (Cloudflare's file storage) holds the public files: the checkpoint, tiles and entry bundles.
- **D1** (Cloudflare's database) holds the log's private state: which positions have been handed out, the tree's current size, the *lease* that lets only one writer work at a time, and the duplicate index for antispam.

It runs in a Cloudflare Worker, typically inside a Durable Object, and needs neither the `nodejs_compat` flag nor `@cloudflare/workers-types`. [Choosing a storage driver](https://markkevans.github.io/tessellog/guides/drivers) explains how to set it up.

```sh
npm install @tessellog/driver-cloudflare @tessellog/appender
```

<!-- snippet: drivers/cloudflare.ts -->
```ts
import { createAppender } from "@tessellog/appender";
import type { NoteSigner } from "@tessellog/core";
import { openCloudflareDriver, type D1DatabaseLike, type R2BucketLike } from "@tessellog/driver-cloudflare";

type Env = { readonly LOG_BUCKET: R2BucketLike; readonly LOG_DB: D1DatabaseLike };

export const openLogOnCloudflare = async (env: Env, signer: NoteSigner) => {
  const driver = await openCloudflareDriver({ bucket: env.LOG_BUCKET, db: env.LOG_DB, leaseDuration: 15_000 });
  return { driver, appender: createAppender({ driver, signer }) };
};
```

## API

- `openCloudflareDriver({ bucket, db, leaseDuration?, entriesPath?, keepPartialTiles? })` returns a `LogDriver` with `close()`. Set `keepPartialTiles: true` under an R2 bucket lock on `tile/`; see [Locking the stored files](https://markkevans.github.io/tessellog/guides/operations#locking-the-stored-files).
- `createD1AntispamStore({ db })` returns a promise of an `AntispamStore`.
- `createR2ObjectStore` and `createD1Coordinator` are the parts, for use with `@tessellog/driver-object-store`.
- `R2BucketLike` and `D1DatabaseLike` are structural binding types.

Run the appender in a Durable Object, which is the natural single writer. Indices are exact up to 2^63 − 1.

Guide: [choosing a storage driver](https://github.com/markkevans/tessellog/blob/main/docs/guides/drivers.md). Example: [`cloudflare-worker`](https://github.com/markkevans/tessellog/tree/main/examples/cloudflare-worker).

## Licence

Apache-2.0. Part of [tessellog](https://github.com/markkevans/tessellog), a TypeScript port of [Tessera](https://github.com/transparency-dev/tessera). See NOTICE for attribution.
