# @tessellog/http

[Documentation](https://markkevans.github.io/tessellog/) · [API reference](https://markkevans.github.io/tessellog/api/@tessellog/http/)

Part of [tessellog](https://markkevans.github.io/tessellog/), a TypeScript library for transparency logs. New to transparency logs? Start with the [Overview](https://markkevans.github.io/tessellog/guides/concepts).

Serves a tessellog log over **HTTP**. `POST /add` adds a record. `GET` serves the files readers need (the checkpoint, tiles and entry bundles), with cache headers that suit each one.

It is a *fetch-style handler*: a function that takes a web `Request` and returns a `Response`, the standard used by Deno, Bun, Cloudflare Workers and modern Node. `@tessellog/http/node` runs it with Node's built-in web server. [Writing a personality](https://markkevans.github.io/tessellog/guides/personalities) explains how to control who may add records.

```sh
npm install @tessellog/http @tessellog/appender
```

<!-- snippet: personality/http-handler.ts -->
```ts
import { createAppender } from "@tessellog/appender";
import type { NoteSigner } from "@tessellog/core";
import { openPosixDriver } from "@tessellog/driver-posix";
import { createLogHandler } from "@tessellog/http";
import { serveNode } from "@tessellog/http/node";

export const serveLog = async (signer: NoteSigner) => {
  const driver = await openPosixDriver({ root: "./my-log" });
  const appender = createAppender({ driver, signer, checkpointInterval: 1_000 });
  const server = await serveNode({
    handler: createLogHandler({ appender }),
    port: 2024,
    host: "0.0.0.0",
    onError: console.error,
  });
  console.log(`POST entries to ${server.url}add`);

  const stop = async () => {
    await server.close();
    await appender.shutdown();
    await driver.close();
  };
  process.once("SIGTERM", () => {
    stop().catch((error: unknown) => console.error("shutdown failed", error));
  });
};
```

## Behaviour

| Request | Response |
|---|---|
| `POST /add` | `200` with the index, once a published checkpoint includes it. `202` with the index and `Retry-After: 10` if it isn't published within `publicationTimeout` (30 s). `413` over `maxEntryBytes` (65,535 by default) or the log's own limit. `503` with `Retry-After: 1` when the log is too busy. |
| `GET /checkpoint` | `Cache-Control: no-cache` |
| full tiles and bundles | `Cache-Control: public, max-age=31536000, immutable` |
| partial tiles and bundles | `Cache-Control: public, max-age=3600` |
| anything else | `404`, including non-canonical tile paths, or `405` |

## API

- `createLogHandler({ appender, maxEntryBytes?, publicationTimeout?, onError? })` returns a `(request: Request) => Promise<Response>` handler.
- `serveNode({ handler, port, host, onError })` from `@tessellog/http/node` resolves with `{ url, close }`. It accepts any fetch-style handler, including a witness's.

Guide: [writing a personality](https://github.com/markkevans/tessellog/blob/main/docs/guides/personalities.md).

## Licence

Apache-2.0. Part of [tessellog](https://github.com/markkevans/tessellog), a TypeScript port of [Tessera](https://github.com/transparency-dev/tessera). See NOTICE for attribution.
