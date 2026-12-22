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
      const { port } = new URL(server.url);
      const socket = connect(Number(port), "127.0.0.1");
      const received: Buffer[] = [];
      const twoResponses = new Promise<string>((resolve) => {
        socket.on("data", (chunk: Buffer) => {
          received.push(chunk);
          const text = Buffer.concat(received).toString("latin1");
          if ((text.match(/HTTP\/1\.1 /g) ?? []).length === 2) {
            resolve(text);
          }
        });
      });
      socket.write("POST /add HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 200000\r\n\r\n");
      socket.write(Buffer.alloc(200_000));
      socket.write("POST /add HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 5\r\n\r\nalpha");
      const text = await twoResponses;
      socket.destroy();
      expect(text.match(/HTTP\/1\.1 \d{3}/g)).toEqual(["HTTP/1.1 413", "HTTP/1.1 200"]);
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
        await disconnected.promise;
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

  it("normalises paths before routing them", () =>
    withServer(async (server) => {
      await add(server, "alpha");
      expect((await fetch(new URL("/tile/0/../../checkpoint", server.url))).status).toBe(200);
      expect((await fetch(new URL("/tile/0/../../.state/lock", server.url))).status).toBe(404);
    }));
});
