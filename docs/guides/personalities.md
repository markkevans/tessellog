# Writing a personality

A **personality** is your application around the log. It decides what an entry is, who may add one, and how clients talk to it. tessellog takes care of everything below that.

## Designing your log

Answer four questions before you write any code. They come from the *claimant model*, a way of designing transparent systems described on [transparency.dev](https://transparency.dev/how-to-design-a-verifiable-system/). The answers below use a log of software releases as the example.
- What is being claimed? Each entry is a statement, such as "version 1.2 of this project is the file with this hash".
- Who makes the claim? Usually whoever signs the entry. Here it's the project's release process.
- Who relies on it? The people or programs that act on the claim. Here they're the installers that install the release.
- Who can check it? Someone who can tell whether a claim is false. Here it's the project's maintainers, who know which releases they made.

Your answers decide what goes in an entry, who may add entries, what a client refuses, and who must run a monitor. An entry needs enough for the checker to judge the claim. If nobody can check a claim, logging it proves only that it was made.

## The ready-made HTTP API

`@tessellog/http` gives you a *fetch-style handler*. This is a function that takes a web request and returns a response, `(request: Request) => Promise<Response>`. It's the standard way to write a web server in Node, Deno, Bun and Cloudflare Workers. `@tessellog/http/node` serves it with `node:http`:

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

| Request | Response |
|---|---|
| `POST /add` with the entry as the body | `200` with the entry's index as text, once a published checkpoint includes it |
| | `202` with the index and `Retry-After: 10` if the entry is not published within `publicationTimeout` (30 seconds by default). The entry has its place in the log, but you can't prove it yet. This can happen when the witnesses the log needs can't be reached. |
| | `413` if the body is larger than `maxEntryBytes` (65,535 by default; the body is not read in full), or larger than the log's own limit, such as 256 KiB for a static CT log |
| | `503` with `Retry-After: 1` when the log is too busy ([pushback](./life-of-an-entry.md#when-the-log-is-busy-pushback)) |
| `GET /checkpoint` | the signed checkpoint, with `Cache-Control: no-cache` |
| `GET /tile/<L>/<N>` and `GET /tile/entries/<N>` | full tiles and bundles, with `Cache-Control: public, max-age=31536000, immutable` |
| `GET /tile/<L>/<N>.p/<W>` and `GET /tile/entries/<N>.p/<W>` | partial tiles and bundles, with `Cache-Control: public, max-age=3600` |
| anything else | `404` (non-canonical tile paths too) or `405` |

An unexpected failure returns `500 internal error`. The error itself goes to `onError`, and the client never sees it.

## Who may add records

By default, `createLogHandler` lets anyone add a record with `POST /add`. That suits a few public logs, but most should accept records only from people or systems they trust. Keep reading open to everyone, because the log is there to be checked.

The simplest protection is a shared secret token. This wrapper refuses `POST /add` without the right token. Every other request is a read, and it passes straight through:

<!-- snippet: personality/require-token.ts -->
```ts
import { timingSafeEqual } from "node:crypto";
import type { LogHandler } from "@tessellog/http";

const sameToken = (given: string, expected: string): boolean => {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

export const requireToken =
  (handler: LogHandler, token: string): LogHandler =>
  async (request) => {
    const adding = new URL(request.url).pathname === "/add";
    const given = request.headers.get("authorization") ?? "";
    if (adding && !sameToken(given, `Bearer ${token}`)) {
      return new Response("unauthorised\n", { status: 401, headers: { "www-authenticate": "Bearer" } });
    }
    return handler(request);
  };
```

Use it as `requireToken(createLogHandler({ appender }), process.env["LOG_TOKEN"] ?? "")`, and have submitters send `Authorization: Bearer <token>`. The token is compared in constant time. That way nobody can work out its value from how long a refusal takes. If you need more than one shared token, such as per-user keys, signed requests or OAuth, check the request in the same place, before calling the handler.

Some protections belong outside your code. Put them in a front server such as nginx, a load balancer, or your cloud platform:
- HTTPS. `serveNode` speaks plain HTTP, so put it behind something that handles HTTPS.
- Rate limits, so one client can't flood the log. [Antispam](./antispam.md) doesn't do this. It only spots exact duplicates.
- Request timeouts. `POST /add` can take up to `publicationTimeout` (30 seconds by default) to answer, so allow at least that long.

## Your own API

Most personalities check each entry and choose their own responses. To do that, call the appender directly:

<!-- snippet: personality/custom-route.ts -->
```ts
import { EntryTooLargeError, PushbackError, type Appender } from "@tessellog/appender";

export const addRelease = async (appender: Appender, manifest: unknown): Promise<Response> => {
  if (typeof manifest !== "object" || manifest === null || !("artifact" in manifest)) {
    return new Response("a release manifest needs an artifact\n", { status: 400 });
  }
  try {
    const { index, isDup } = await appender.add(new TextEncoder().encode(JSON.stringify(manifest)));
    const checkpoint = await appender.awaitPublication(index);
    return Response.json({ index: index.toString(), isDup, checkpoint: new TextDecoder().decode(checkpoint) });
  } catch (error) {
    if (error instanceof PushbackError) {
      return new Response("busy, retry shortly\n", { status: 503, headers: { "retry-after": "1" } });
    }
    if (error instanceof EntryTooLargeError) {
      return new Response(`${error.message}\n`, { status: 413 });
    }
    throw error;
  }
};
```

A few things to decide and handle:
- **What you log.** Log the exact bytes you want people to verify (a *canonical encoding*), not a structure whose serialisation might change.
- **Whether to wait for publication.** `add` returns in milliseconds, once the record's position is safely stored. `awaitPublication` waits for the next checkpoint, which can take up to `checkpointInterval`. Wait when the caller needs a proof straight away. Otherwise return just the index.
- **Pushback.** When too many entries are waiting to be added to the tree, `add` throws `PushbackError`. [The life of an entry](./life-of-an-entry.md#when-the-log-is-busy-pushback) explains pushback, and the [tuning table](./operations.md#tuning) lists the limits. With a persistent antispam store, you may also get `PushbackAntispamError`, a subclass. It means the duplicate checker has fallen too far behind. Both errors mean "slow down", so answer 503 instead of retrying in a loop.
- **Errors.** Entries over the size limit throw `EntryTooLargeError`. The limit is 65,535 bytes, or 256 KiB for Certificate Transparency. A layout that checks entries itself, such as static CT, throws a plain `Error` with the reason.

## Serving reads at scale

Reads are static files, so the process that writes the log doesn't have to serve them.
- POSIX: serve the directory, except `.state/`, from nginx or a CDN.
- AWS: make `checkpoint` and `tile/` readable from the bucket or CloudFront, as the [`aws-log`](../../examples/aws-log) example does.
- Cloudflare: serve reads through your Worker with `createLogHandler`, which only ever serves public files. You can put a custom domain on the R2 bucket instead. If you do, add a rule that blocks paths starting with `.state/`. Without it, a custom domain exposes the whole bucket.

Use the cache lifetimes in the table above. Don't cache `checkpoint` for long, or clients will see an out-of-date log.

To let web pages on other sites check your log in the visitor's browser, allow cross-origin (CORS) `GET` requests from any site. `createLogHandler` already allows them, by sending `access-control-allow-origin: *` with the public files. For S3, R2 or a CDN, set the same thing in the bucket's or CDN's CORS settings. [Checking records in the browser](./browser.md) has more.

## Examples

- `tessellog serve` ([The tessellog command](./cli.md#running-a-log)): the handler above on the POSIX driver, from the command line. Its source is in [`packages/cli`](../../packages/cli).
- [`aws-log`](../../examples/aws-log): the handler on S3 and DynamoDB. Clients read from S3.
- [`cloudflare-worker`](../../examples/cloudflare-worker): a Worker and Durable Object over R2 and D1.
