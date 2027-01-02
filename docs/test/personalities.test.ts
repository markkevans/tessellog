import { access } from "node:fs/promises";
import { join } from "node:path";
import { createAppender, createMemoryDriver, type Appender } from "@tessellog/appender";
import { signerFromKey } from "@tessellog/core";
import { createLogHandler } from "@tessellog/http";
import { serveNode } from "@tessellog/http/node";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deduplicatingAppender } from "../snippets/antispam/deduplicate.js";
import { addRelease } from "../snippets/personality/custom-route.js";
import { serveLog } from "../snippets/personality/http-handler.js";
import { requireToken } from "../snippets/personality/require-token.js";
import { inFolder } from "./fixtures/folder.js";
import { logKeys } from "./fixtures/served-log.js";

afterEach(() => {
  vi.restoreAllMocks();
});

const signer = () => signerFromKey(logKeys().signerKey);

const withAppender = async (options: Partial<Parameters<typeof createAppender>[0]>, test: (appender: Appender) => Promise<void>): Promise<void> => {
  const appender = createAppender({ driver: createMemoryDriver(), signer: signer(), batching: { writeAtSize: 1 }, checkpointInterval: 10, ...options });
  try {
    await test(appender);
  } finally {
    await appender.shutdown();
  }
};

const replied = async (response: Response) => ({ status: response.status, body: await response.text() });

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

describe("the personalities guide's release route", () => {
  it.each([null, "a string", { version: "1.0.0" }])("refuses %j, which isn't a manifest with an artifact", (manifest) =>
    withAppender({}, async (appender) => {
      expect(await replied(await addRelease(appender, manifest))).toEqual({ status: 400, body: "a release manifest needs an artifact\n" });
    }));

  it("adds a manifest and replies with its index and the checkpoint that includes it", () =>
    withAppender({}, async (appender) => {
      const response = await addRelease(appender, { artifact: "tool-1.0.0.tgz" });
      const body: unknown = await response.json();
      expect(body).toEqual({ index: "0", isDup: false, checkpoint: expect.stringMatching(/^example\.com\/my-log\n1\n/) });
    }));

  it("asks the caller to retry when the appender pushes back", () =>
    withAppender({ batching: { writeAtSize: 1_000, writeAtAge: 60_000 }, pushback: { maxOutstanding: 1 } }, async (appender) => {
      const waiting = addRelease(appender, { artifact: "first.tgz" });
      const response = await addRelease(appender, { artifact: "second.tgz" });
      expect({ ...(await replied(response)), retryAfter: response.headers.get("retry-after") }).toEqual({
        status: 503,
        body: "busy, retry shortly\n",
        retryAfter: "1",
      });
      await appender.shutdown();
      expect((await waiting).status).toBe(200);
    }));

  it("refuses a manifest too large for an entry", () =>
    withAppender({}, async (appender) => {
      const artifact = "x".repeat(70_000);
      const size = JSON.stringify({ artifact }).length;
      expect(await replied(await addRelease(appender, { artifact }))).toEqual({
        status: 413,
        body: `entry of ${size} bytes exceeds the 65535-byte limit\n`,
      });
    }));
});

describe("the personalities guide's token check", () => {
  const withProtectedLog = (test: (url: string) => Promise<void>): Promise<void> =>
    withAppender({}, async (appender) => {
      const server = await serveNode({ handler: requireToken(createLogHandler({ appender }), "s3cret"), port: 0, host: "127.0.0.1", onError: console.error });
      try {
        await test(server.url);
      } finally {
        await server.close();
      }
    });

  const add = (url: string, headers: Record<string, string>) => fetch(new URL("add", url), { method: "POST", headers, body: "entry" });

  it.each([{}, { authorization: "Bearer wrong" }, { authorization: "s3cret" }])("refuses an add with %j", (headers) =>
    withProtectedLog(async (url) => {
      const response = await add(url, headers);
      expect({ ...(await replied(response)), challenge: response.headers.get("www-authenticate") }).toEqual({
        status: 401,
        body: "unauthorised\n",
        challenge: "Bearer",
      });
    }));

  it("adds with the right token, and serves reads to anyone", () =>
    withProtectedLog(async (url) => {
      expect(await replied(await add(url, { authorization: "Bearer s3cret" }))).toEqual({ status: 200, body: "0\n" });
      expect((await fetch(new URL("checkpoint", url))).status).toBe(200);
    }));
});

describe("the personalities guide's HTTP log", () => {
  it("serves a POSIX log on port 2024 and shuts it down on SIGTERM", () =>
    inFolder(async (folder) => {
      const printed = vi.spyOn(console, "log").mockImplementation(() => undefined);
      await serveLog(signer());
      expect(printed.mock.calls).toEqual([["POST entries to http://0.0.0.0:2024/add"]]);
      expect(await replied(await fetch("http://127.0.0.1:2024/add", { method: "POST", body: "hello" }))).toEqual({ status: 200, body: "0\n" });
      process.emit("SIGTERM");
      await vi.waitFor(async () => expect(await exists(join(folder, "my-log", ".state", "lock"))).toBe(false));
      await expect(fetch("http://127.0.0.1:2024/checkpoint")).rejects.toThrow();
    }));
});

describe("the antispam guide's deduplicating appender", () => {
  it("gives the same entry the same index the second time, marked as a duplicate", () =>
    inFolder(async () => {
      const printed = vi.spyOn(console, "log").mockImplementation(() => undefined);
      const appender = await deduplicatingAppender(signer());
      await appender.shutdown();
      expect(printed.mock.calls).toEqual([[true, true]]);
    }));
});
