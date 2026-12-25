import { createAppender, createMemoryDriver } from "@tessellog/appender";
import { generateNoteKey, parseSignerKey, type Result } from "@tessellog/core";
import { connect } from "node:net";
import { describe, expect, it } from "vitest";
import { createLogHandler } from "../src/index.js";
import { serveNode, type RunningServer } from "../src/node.js";

const signal = (): { readonly promise: Promise<void>; readonly resolve: () => void } => {
  const resolvers: Array<() => void> = [];
  const promise = new Promise<void>((resolve) => {
    resolvers.push(resolve);
  });
  return { promise, resolve: () => resolvers.forEach((resolve) => resolve()) };
};

const unwrap = <T>(result: Result<T>): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

const withServer = async (
  test: (server: RunningServer) => Promise<void>,
  onError: (error: unknown) => void = console.error,
): Promise<void> => {
  const appender = createAppender({
    driver: createMemoryDriver(),
    signer: unwrap(parseSignerKey(unwrap(generateNoteKey({ name: "example.com/log" })).signerKey)),
    checkpointInterval: 10,
  });
  const server = await serveNode({
    handler: createLogHandler({ appender, onError }),
    port: 0,
    host: "127.0.0.1",
    onError,
  });
  try {
    await test(server);
  } finally {
    await server.close();
    await appender.shutdown();
  }
};

const exchange = (server: RunningServer, request: string | readonly (string | Buffer)[], responses: number): Promise<string> => {
  const socket = connect(Number(new URL(server.url).port), "127.0.0.1");
  const received: Buffer[] = [];
  const text = (): string => Buffer.concat(received).toString("latin1");
  const answered = new Promise<string>((resolve, reject) => {
    socket.on("data", (chunk: Buffer) => {
      received.push(chunk);
      if ((text().match(/HTTP\/1\.1 \d{3}/g) ?? []).length >= responses) {
        resolve(text());
      }
    });
    socket.on("error", reject);
    socket.on("close", () => reject(new Error(`connection closed after ${JSON.stringify(text())}`)));
  });
  (typeof request === "string" ? [request] : request).forEach((part) => socket.write(part));
  return answered.finally(() => socket.destroy());
};

const statusesIn = (text: string): readonly string[] => text.match(/HTTP\/1\.1 \d{3}/g) ?? [];

const add = (server: RunningServer, body: string | Uint8Array<ArrayBuffer>): Promise<Response> =>
  fetch(new URL("add", server.url), { method: "POST", body });

describe("serving a log handler with node:http", () => {
  it("passes requests through and answers with the handler's response", () =>
    withServer(async (server) => {
      const response = await add(server, "alpha");
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("0\n");
      const checkpoint = await fetch(new URL("checkpoint", server.url));
      expect(checkpoint.headers.get("cache-control")).toBe("no-cache");
    }));

  it("stops reading an oversized body and keeps serving", () =>
    withServer(async (server) => {
      expect((await add(server, new Uint8Array(65_536))).status).toBe(413);
      expect((await add(server, "alpha")).status).toBe(200);
    }));

  it("stops reading a body many chunks over the limit and keeps serving", () =>
    withServer(async (server) => {
      expect((await add(server, new Uint8Array(4 * 1024 * 1024))).status).toBe(413);
      expect((await add(server, "alpha")).status).toBe(200);
    }));

  it("answers the next request on a connection after refusing an oversized body", () =>
    withServer(async (server) => {
      const text = await exchange(
        server,
        [
          "POST /add HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 200000\r\n\r\n",
          Buffer.alloc(200_000),
          "POST /add HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 5\r\n\r\nalpha",
        ],
        2,
      );
      expect(statusesIn(text)).toEqual(["HTTP/1.1 413", "HTTP/1.1 200"]);
    }));

  it("reports a client that disconnects mid-upload and keeps serving", async () => {
    const reported: unknown[] = [];
    const disconnected = signal();
    await withServer(
      async (server) => {
        const { port } = new URL(server.url);
        const socket = connect(Number(port), "127.0.0.1", () => {
          socket.write("POST /add HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 100\r\n\r\nabc", () => socket.destroy());
        });
        socket.on("error", () => disconnected.resolve());
        try {
          await disconnected.promise;
        } finally {
          socket.destroy();
        }
        expect((await add(server, "alpha")).status).toBe(200);
      },
      (error) => {
        reported.push(error);
        disconnected.resolve();
      },
    );
    expect(reported).toEqual([expect.objectContaining({ message: "aborted", code: "ECONNRESET" })]);
  });

  it("closes even while a request is still being answered", async () => {
    const answering = signal();
    const server = await serveNode({
      handler: () => {
        answering.resolve();
        return new Promise<Response>(() => {});
      },
      port: 0,
      host: "127.0.0.1",
      onError: console.error,
    });
    const pending = fetch(new URL("checkpoint", server.url));
    await answering.promise;
    await server.close();
    await expect(pending).rejects.toThrow("fetch failed");
  });

  it("stops accepting connections once closed", async () => {
    const appender = createAppender({
      driver: createMemoryDriver(),
      signer: unwrap(parseSignerKey(unwrap(generateNoteKey({ name: "example.com/log" })).signerKey)),
    });
    const server = await serveNode({ handler: createLogHandler({ appender }), port: 0, host: "127.0.0.1", onError: console.error });
    await server.close();
    await appender.shutdown();
    await expect(fetch(new URL("checkpoint", server.url))).rejects.toThrow("fetch failed");
  });

  it.each([
    ["dot segments", "/tile/0/../../checkpoint", "HTTP/1.1 200"],
    ["percent-encoded dot segments", "/tile/0/%2e%2e/%2E%2E/checkpoint", "HTTP/1.1 200"],
    ["dot segments reaching driver state", "/tile/0/../../.state/lock", "HTTP/1.1 404"],
    ["percent-encoded dot segments reaching driver state", "/tile/%2e%2e/.state/lock", "HTTP/1.1 404"],
  ])("routes a raw request path with %s after normalising it", (_, path, status) =>
    withServer(async (server) => {
      await add(server, "alpha");
      const text = await exchange(server, `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`, 1);
      expect(statusesIn(text)).toEqual([status]);
    }),
  );
});

describe("passing requests on to the handler", () => {
  const echoing = async (test: (url: string) => Promise<void>): Promise<void> => {
    const server = await serveNode({
      handler: async (request) =>
        new Response(
          JSON.stringify({
            authorization: request.headers.get("authorization"),
            contentType: request.headers.get("content-type"),
            body: request.method === "POST" ? await request.text() : null,
          }),
        ),
      port: 0,
      host: "127.0.0.1",
      onError: console.error,
    });
    try {
      await test(server.url);
    } finally {
      await server.close();
    }
  };

  it("passes on the request's headers, so a wrapper can check who is asking", () =>
    echoing(async (url) => {
      const response = await fetch(new URL("add", url), {
        method: "POST",
        headers: { authorization: "Bearer s3cret", "content-type": "text/plain" },
        body: "an entry",
      });
      expect(await response.json()).toEqual({ authorization: "Bearer s3cret", contentType: "text/plain", body: "an entry" });
    }));
});

describe("answering when a handler fails", () => {
  it("answers 500 and keeps the connection usable", async () => {
    const reported: unknown[] = [];
    const failure = new Error("storage unavailable");
    const server = await serveNode({
      handler: async (request) => {
        if (new URL(request.url).pathname === "/fail") {
          throw failure;
        }
        return new Response("ok\n");
      },
      port: 0,
      host: "127.0.0.1",
      onError: (error) => reported.push(error),
    });
    try {
      const text = await exchange(
        server,
        ["GET /fail HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n", "GET /ok HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n"],
        2,
      );
      expect([statusesIn(text), reported]).toEqual([["HTTP/1.1 500", "HTTP/1.1 200"], [failure]]);
    } finally {
      await server.close();
    }
  });

  it("drops the connection when a response fails after its headers were sent", async () => {
    const reported: unknown[] = [];
    const failure = new Error("body unavailable");
    const server = await serveNode({
      handler: async () =>
        new Response(
          new ReadableStream({
            start: (controller) => controller.error(failure),
          }),
        ),
      port: 0,
      host: "127.0.0.1",
      onError: (error) => reported.push(error),
    });
    try {
      await expect(fetch(new URL("checkpoint", server.url)).then((response) => response.text())).rejects.toBeInstanceOf(Error);
      expect(reported).toEqual([failure]);
    } finally {
      await server.close();
    }
  });
});

describe("answering requests a fetch-style handler can't represent", () => {
  it.each([
    ["the TRACE method", "TRACE /checkpoint HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"],
    ["an empty-authority path", "GET // HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"],
  ])("answers %s with 400 and keeps serving", (_, request) =>
    withServer(async (server) => {
      const text = await exchange(server, [request, "GET /checkpoint HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n"], 2);
      expect(statusesIn(text)).toEqual(["HTTP/1.1 400", "HTTP/1.1 200"]);
    }),
  );
});
