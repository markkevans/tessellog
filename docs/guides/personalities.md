# Writing a personality

A **personality** is your application around the log. It decides what an entry is, who may add one, and how clients talk to it. tessellog takes care of everything below that.

## Designing your log

Before writing code, it helps to answer four questions. They come from the *claimant model*, a way of designing transparent systems described on [transparency.dev](https://transparency.dev/how-to-design-a-verifiable-system/):
- **What is being claimed?** Each entry is a statement, such as "version 1.2 of this project is the file with this hash".
- **Who makes the claim?** Usually whoever signs the entry: here, the project's release process.
- **Who relies on it?** The people or programs that act on the claim: here, installers that install the release.
- **Who can check it?** Someone who can tell whether a claim is false: here, the project's maintainers, who know which releases they made.

The answers decide what goes in an entry (enough for the checker to judge it), who may add entries, what a client refuses, and who must run a monitor. If nobody can check a claim, logging it proves only that it was made.

## The ready-made HTTP API

`@tessellog/http` provides a *fetch-style handler*: a function that takes a web request and returns a response, `(request: Request) => Promise<Response>`. That is the standard way to write a web server in Node, Deno, Bun and Cloudflare Workers. `@tessellog/http/node` serves it with `node:http`:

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

  process.once("SIGTERM", async () => {
    await server.close();
    await appender.shutdown();
    await driver.close();
  });
};
```

| Request | Response |
|---|---|
| `POST /add` with the entry as the body | `200` with the entry's index as text, once a published checkpoint includes it |
| | `202` with the index and `Retry-After: 10` if the entry is not published within `publicationTimeout` (30 seconds by default). The entry has its place in the log; it just isn't provable yet. This happens when, for example, the witnesses the log needs can't be reached. |
| | `413` if the body is larger than `maxEntryBytes` (65,535 by default; the body is not read in full), or larger than the log's own limit, such as 256 KiB for a static CT log |
| | `503` with `Retry-After: 1` when the log is too busy ([pushback](./life-of-an-entry.md#when-the-log-is-busy-pushback)) |
| `GET /checkpoint` | the signed checkpoint, with `Cache-Control: no-cache` |
| `GET /tile/<L>/<N>` and `GET /tile/entries/<N>` | full tiles and bundles, with `Cache-Control: public, max-age=31536000, immutable` |
| `GET /tile/<L>/<N>.p/<W>` and `GET /tile/entries/<N>.p/<W>` | partial tiles and bundles, with `Cache-Control: public, max-age=3600` |
| anything else | `404` (non-canonical tile paths too) or `405` |

Unexpected failures become `500 internal error`, and the error goes to `onError` rather than to the client.

## Who may add records

Out of the box, `createLogHandler` lets **anyone** add a record with `POST /add`. That is right for a few public logs, but most logs should only accept records from people or systems they trust. Reading the log should stay open to everyone: being publicly checkable is the point.

The simplest protection is a shared secret token. This wrapper refuses `POST /add` without the right token, and passes every other request, the reads, straight through:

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

Use it as `requireToken(createLogHandler({ appender }), process.env["LOG_TOKEN"] ?? "")`, and have submitters send `Authorization: Bearer <token>`. The token is compared in constant time, so its value can't be worked out from how long a refusal takes. For anything beyond one shared token, such as per-user keys, signed requests or OAuth, check the request in the same place, before calling the handler.

Some protections belong outside your code, in a front server such as nginx, a load balancer, or your cloud platform:
- **HTTPS.** `serveNode` speaks plain HTTP. Put it behind something that handles HTTPS for it.
- **Rate limits.** Stop one client from flooding the log. [Antispam](./antispam.md) is not rate limiting: it only spots exact duplicates.
- **Request timeouts.** `POST /add` can take up to `publicationTimeout` (30 seconds by default) to answer, so allow at least that long.

## Your own API

Most personalities validate entries and choose their own responses. Call the appender directly:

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

Things to decide:
- **What exactly is logged.** Log a canonical encoding (the exact bytes you want people to verify), not a structure whose serialisation might change.
- **Whether to wait for publication.** `add` returns once the record's position is safely stored, in milliseconds. `awaitPublication` waits for the next checkpoint, up to `checkpointInterval`. Wait when the caller needs a proof straight away, and return just the index when it doesn't.
- **Pushback.** When too many entries are waiting to be added to the tree, `add` throws `PushbackError` ([what pushback is](./life-of-an-entry.md#when-the-log-is-busy-pushback); the limits are in the [tuning table](./operations.md#tuning)). With a persistent antispam store, `PushbackAntispamError` (a subclass) means the duplicate checker has fallen too far behind. Both mean "slow down": answer 503 rather than retrying in a loop.
- **Errors.** `EntryTooLargeError` is thrown for entries over the size limit (65,535 bytes, or 256 KiB for Certificate Transparency). A layout's own validation (static CT, for example) throws a plain `Error` with the reason.

## Serving reads at scale

Reads are static files, so the writer need not serve them at all:
- **POSIX:** serve the directory, except `.state/`, from nginx or a CDN.
- **AWS:** make `checkpoint` and `tile/` readable from the bucket or CloudFront, as the [`aws-log`](../../examples/aws-log) example does.
- **Cloudflare:** serve reads through your Worker with `createLogHandler`, which only ever serves public files. If you put a custom domain on the R2 bucket instead, add a rule that blocks paths starting with `.state/`, because a custom domain otherwise exposes the whole bucket.

Use the cache lifetimes in the table above. Never cache `checkpoint` for long, or clients will see a stale log.

To let web pages on other sites check your log in the visitor's browser, allow `GET` requests from any origin (CORS). `createLogHandler` already does, by sending `access-control-allow-origin: *` with the public files. For S3, R2 or a CDN, set the same in the bucket's or CDN's CORS settings ([Checking records in the browser](./browser.md)).

## Examples

- `tessellog serve` ([The tessellog command](./cli.md#running-a-log)): the handler above on the POSIX driver, from the command line. Its source is in [`packages/cli`](../../packages/cli).
- [`aws-log`](../../examples/aws-log): the handler on S3 and DynamoDB. Clients read from S3.
- [`cloudflare-worker`](../../examples/cloudflare-worker): a Worker and Durable Object over R2 and D1.
