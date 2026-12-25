import { createAppender, createMemoryDriver, type Appender, type AppenderOptions } from "@tessellog/appender";
import { decodeBundle, generateNoteKey, parseSignerKey, type Result } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { createLogHandler, type LogHandler, type LogHandlerOptions } from "../src/index.js";

const ORIGIN = "example.com/log";
const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
const BASE = "http://log.example/";

const unwrap = <T>(result: Result<T>): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

const appenderWith = (overrides?: Partial<AppenderOptions>): Appender =>
  createAppender({
    driver: createMemoryDriver(),
    signer: unwrap(parseSignerKey(unwrap(generateNoteKey({ name: ORIGIN })).signerKey)),
    checkpointInterval: 10,
    ...overrides,
  });

const withHandler = async (
  test: (handler: LogHandler) => Promise<void>,
  {
    appender = appenderWith(),
    ...options
  }: Partial<LogHandlerOptions> & { readonly appender?: Appender } = {},
): Promise<void> => {
  try {
    await test(createLogHandler({ appender, ...options }));
  } finally {
    await appender.shutdown();
  }
};

const post = (handler: LogHandler, body?: string | Uint8Array<ArrayBuffer>): Promise<Response> =>
  handler(new Request(new URL("add", BASE), { method: "POST", ...(body === undefined ? {} : { body }) }));

const get = (handler: LogHandler, path: string, method = "GET"): Promise<Response> =>
  handler(new Request(new URL(path, BASE), { method }));

const addedIndex = async (handler: LogHandler, text: string): Promise<bigint> => {
  const response = await post(handler, text);
  expect(response.status).toBe(200);
  return BigInt(await response.text());
};

describe("adding entries through the log handler", () => {
  it("answers with the index once a published checkpoint covers the entry", () =>
    withHandler(async (handler) => {
      expect(await addedIndex(handler, "alpha")).toBe(0n);
      expect(await (await get(handler, "checkpoint")).text()).toMatch(new RegExp(`^${ORIGIN}\n1\n`));
    }));

  it("stores exactly the bytes it was sent", () =>
    withHandler(async (handler) => {
      await addedIndex(handler, "alpha");
      await addedIndex(handler, "beta");
      const bundle = new Uint8Array(await (await get(handler, "tile/entries/000.p/2")).arrayBuffer());
      expect(decodeBundle(bundle)).toEqual({ ok: true, value: [utf8("alpha"), utf8("beta")] });
    }));

  it("treats a POST without a body as an empty entry", () =>
    withHandler(async (handler) => {
      expect(await (await post(handler)).text()).toBe("0\n");
      const bundle = new Uint8Array(await (await get(handler, "tile/entries/000.p/1")).arrayBuffer());
      expect(decodeBundle(bundle)).toEqual({ ok: true, value: [new Uint8Array()] });
    }));

  it("accepts an entry of exactly the layout's largest size", () =>
    withHandler(async (handler) => {
      expect((await post(handler, new Uint8Array(65_535))).status).toBe(200);
    }));

  it("refuses a larger entry without reading it whole", () =>
    withHandler(async (handler) => {
      const pulled: number[] = [];
      const cancelled: unknown[] = [];
      const endless = new ReadableStream<Uint8Array>({
        pull: (controller) => {
          pulled.push(pulled.length);
          controller.enqueue(new Uint8Array(16_384));
        },
        cancel: (reason) => {
          cancelled.push(reason);
        },
      });
      const streamed = { method: "POST", body: endless, duplex: "half" };
      const response = await handler(new Request(new URL("add", BASE), streamed));
      expect(response.status).toBe(413);
      expect(await response.text()).toBe("entries are limited to 65535 bytes\n");
      expect(cancelled).toHaveLength(1);
      expect(pulled.length).toBeLessThanOrEqual(5);
    }));

  it("applies a smaller limit when given one", () =>
    withHandler(
      async (handler) => {
        expect((await post(handler, "12345")).status).toBe(200);
        expect((await post(handler, "123456")).status).toBe(413);
      },
      { maxEntryBytes: 5 },
    ));

  it("answers 202 with the index when the entry is not published within the publication timeout", () =>
    withHandler(
      async (handler) => {
        const response = await post(handler, "alpha");
        expect(response.status).toBe(202);
        expect(await response.text()).toBe("0\n");
        expect(response.headers.get("retry-after")).toBe("10");
      },
      { appender: appenderWith({ checkpointInterval: 60_000 }), publicationTimeout: 20 },
    ));

  it("waits up to 30 seconds by default before answering 202", () =>
    withHandler(async (handler) => {
      expect((await post(handler, "alpha")).status).toBe(200);
    }));

  it("answers 413 when the appender refuses an entry as too large for its layout", () =>
    withHandler(
      async (handler) => {
        const response = await post(handler, new Uint8Array(70_000));
        expect(response.status).toBe(413);
        expect(await response.text()).toBe("entry of 70000 bytes exceeds the 65535-byte limit\n");
      },
      { maxEntryBytes: 100_000 },
    ));

  it("asks clients to retry later when the log pushes back", () =>
    withHandler(
      async (handler) => {
        const responses = await Promise.all(Array.from({ length: 20 }, (_, i) => post(handler, `entry ${i}`)));
        const statuses = responses.map(({ status }) => status);
        expect(statuses).toContain(503);
        expect(statuses.filter((status) => status !== 503 && status !== 200)).toEqual([]);
        const busy = responses.find(({ status }) => status === 503);
        expect(busy?.headers.get("retry-after")).toBe("1");
        expect(await busy?.text()).toBe("the log is busy, try again\n");
      },
      { appender: appenderWith({ pushback: { maxOutstanding: 1 } }) },
    ));

  it("reports a publication failure as a server error, not as a pending entry", async () => {
    const appender = appenderWith();
    const reported: unknown[] = [];
    await withHandler(
      async (handler) => {
        const response = await post(handler, "a");
        expect(response.status).toBe(500);
        expect(reported).toEqual([new Error("publisher broke")]);
      },
      {
        appender: {
          ...appender,
          awaitPublication: async () => {
            throw new Error("publisher broke");
          },
          shutdown: appender.shutdown,
        },
        onError: (error) => reported.push(error),
      },
    );
  });

  it("reports an unexpected failure as a server error without leaking it", async () => {
    const appender = appenderWith();
    const reported: unknown[] = [];
    await withHandler(
      async (handler) => {
        const response = await post(handler, "a");
        expect(response.status).toBe(500);
        expect(await response.text()).toBe("internal error\n");
        expect(reported).toEqual([new Error("disk on fire")]);
      },
      {
        appender: {
          ...appender,
          add: async () => {
            throw new Error("disk on fire");
          },
          shutdown: appender.shutdown,
        },
        onError: (error) => reported.push(error),
      },
    );
  });
});

describe("serving a log through the log handler", () => {
  it("lets a web page on any site read the log's public files, but not add to it", () =>
    withHandler(async (handler) => {
      await addedIndex(handler, "alpha");
      const checkpoint = await get(handler, "checkpoint");
      const tile = await get(handler, "tile/0/000.p/1");
      const bundle = await get(handler, "tile/entries/000.p/1");
      expect([checkpoint, tile, bundle].map((response) => response.headers.get("access-control-allow-origin"))).toEqual(["*", "*", "*"]);
      const added = await handler(new Request("http://log.example/add", { method: "POST", body: "beta" }));
      expect(added.headers.get("access-control-allow-origin")).toBeNull();
    }));

  it("serves the checkpoint as uncacheable text", () =>
    withHandler(async (handler) => {
      await addedIndex(handler, "alpha");
      const response = await get(handler, "checkpoint");
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-cache");
      expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    }));

  it("lets caches keep partial tiles for an hour and full tiles forever", () =>
    withHandler(
      async (handler) => {
        await Promise.all(Array.from({ length: 257 }, (_, i) => addedIndex(handler, `entry ${i}`)));
        const partial = await get(handler, "tile/0/001.p/1");
        const full = await get(handler, "tile/0/000");
        const bundle = await get(handler, "tile/entries/000");
        expect(partial.headers.get("cache-control")).toBe("public, max-age=3600");
        expect(full.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
        expect(bundle.headers.get("content-type")).toBe("application/octet-stream");
        expect((await full.arrayBuffer()).byteLength).toBe(256 * 32);
      },
      { appender: appenderWith({ batching: { maxSize: 257 } }) },
    ));

  it("answers HEAD requests with GET's status and headers", () =>
    withHandler(async (handler) => {
      await addedIndex(handler, "alpha");
      const headersOf = (response: Response) => ({
        status: response.status,
        contentType: response.headers.get("content-type"),
        cacheControl: response.headers.get("cache-control"),
      });
      expect(headersOf(await get(handler, "checkpoint", "HEAD"))).toEqual(headersOf(await get(handler, "checkpoint")));
      expect(headersOf(await get(handler, "tile/0/000.p/1", "HEAD"))).toEqual(headersOf(await get(handler, "tile/0/000.p/1")));
    }));

  it.each(["checkpoint", "tile/0/000.p/1", "tile/entries/000.p/1", "tile/0/999"])(
    "answers HEAD %s without a body, giving the length GET would send",
    (path) =>
      withHandler(async (handler) => {
        await addedIndex(handler, "alpha");
        const head = await get(handler, path, "HEAD");
        const full = await get(handler, path);
        const length = (await full.arrayBuffer()).byteLength;
        expect([head.status, head.body, head.headers.get("content-length")]).toEqual([full.status, null, String(length)]);
      }),
  );

  it.each([
    "",
    ".state/lock",
    "tile/0/x1/000",
    "tile/0/000.p/0",
    "tile/0/000.p/256",
    "tile/0/999",
    "tile/0/x000/000",
    "tile/0/x999/x999/x999/x999/x999/x999/999",
    "tile/64/000",
    "tile/entries/001",
    "tile/0/x000/000.p/1",
    "tile/entries/x000/000.p/1",
    "xtile/0/000.p/1",
    "tile/0/x018/x446/x744/x073/x709/x551/616",
  ])("answers 404 for %j", (path) =>
    withHandler(async (handler) => {
      await addedIndex(handler, "alpha");
      const response = await get(handler, path);
      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
      expect(await response.text()).toBe("not found\n");
    }),
  );

  it.each([
    ["add", "GET", "POST"],
    ["checkpoint", "POST", "GET, HEAD"],
    ["tile/0/000.p/1", "DELETE", "GET, HEAD"],
  ])("refuses %s with method %s", (path, method, allowed) =>
    withHandler(async (handler) => {
      const response = await get(handler, path, method);
      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe(allowed);
      expect(await response.text()).toBe("method not allowed\n");
    }),
  );
});

describe("reading a request body that arrives in tiny pieces", () => {
  it("handles a full-size entry sent one byte at a time in reasonable time", () =>
    withHandler(async (handler) => {
      const size = 65_535;
      const sent = { count: 0 };
      const body = new ReadableStream<Uint8Array>({
        pull: (controller) => {
          if (sent.count === size) {
            controller.close();
            return;
          }
          sent.count += 1;
          controller.enqueue(Uint8Array.of(97));
        },
      });
      const started = performance.now();
      const streaming = { method: "POST", body, duplex: "half" };
      const response = await handler(new Request(new URL("add", BASE), streaming));
      expect(response.status).toBe(200);
      expect(performance.now() - started).toBeLessThan(3_000);
    }), 30_000);
});
