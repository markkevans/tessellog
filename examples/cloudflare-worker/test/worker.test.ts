import { createHttpFetcher, createLogClient, type LogFetcher } from "@tessellog/client";
import { parseVerifierKey } from "@tessellog/core";
import { Miniflare } from "miniflare";
import { describe, expect, it } from "vitest";
import worker, { LogDurableObject, type Env } from "../src/worker.js";
import { freshKeys, ORIGIN, unwrap } from "./fixtures.js";

const BASE = "https://log.example/";

type Harness = {
  readonly env: Env;
  readonly verifierKey: string;
  readonly durableObject: (env: Env) => LogDurableObject;
};

const withHarness = async (test: (harness: Harness) => Promise<void>, overrides?: Partial<Env>): Promise<void> => {
  const mf = new Miniflare({
    workers: [
      {
        config: {
          name: "tessellog-log",
          compatibilityDate: "2026-08-01",
          manifest: {
            mainModule: "index.js",
            modules: { "index.js": { type: "esm", contents: "export default { fetch() { return new Response('unused') } }" } },
          },
          env: { LOG_BUCKET: { type: "r2" }, LOG_DB: { type: "d1" } },
        },
      },
    ],
  });
  const opened: LogDurableObject[] = [];
  const durableObject = (env: Env): LogDurableObject => {
    const object = new LogDurableObject(undefined, env);
    opened.push(object);
    return object;
  };
  try {
    const { signerKey, verifierKey } = freshKeys();
    const objects = new Map<string, LogDurableObject>();
    const env: Env = {
      LOG_BUCKET: await mf.getR2Bucket("LOG_BUCKET"),
      LOG_DB: await mf.getD1Database("LOG_DB"),
      LOG_PRIVATE_KEY: signerKey,
      LOG: {
        idFromName: (name) => name,
        get: (id) => {
          const name = String(id);
          const object = objects.get(name) ?? durableObject(env);
          objects.set(name, object);
          return object;
        },
      },
      ...overrides,
    };
    await test({ env, verifierKey, durableObject });
  } finally {
    try {
      await Promise.all(opened.map((object) => object.close()));
    } finally {
      await mf.dispose();
    }
  }
};

const fetcherThrough = (env: Env): LogFetcher =>
  createHttpFetcher({ baseUrl: BASE, fetch: async (input) => worker.fetch(new Request(input), env) });

describe("a log on a Cloudflare Worker and Durable Object", () => {
  it("adds entries and proves them with a client", () =>
    withHarness(async ({ env, verifierKey }) => {
      const texts = ["alpha", "bravo", "charlie"];
      const indices = await Promise.all(
        texts.map(async (text) => {
          const response = await worker.fetch(new Request(new URL("add", BASE), { method: "POST", body: text }), env);
          return BigInt(await response.text());
        }),
      );
      const client = createLogClient({
        fetcher: fetcherThrough(env),
        origin: ORIGIN,
        logVerifier: unwrap(parseVerifierKey(verifierKey)),
      });
      const { checkpoint } = unwrap(await client.latestCheckpoint());
      const proofs = await Promise.all(
        texts.map((text, i) =>
          client.proveInclusion({ entry: new TextEncoder().encode(text), index: indices[i] ?? -1n, checkpoint }),
        ),
      );
      expect(proofs.filter(({ ok }) => !ok)).toEqual([]);
    }));

  it("refuses to start without a valid signing key, then serves once restarted with one", () =>
    withHarness(
      async ({ env, durableObject }) => {
        const response = await worker.fetch(new Request(new URL("checkpoint", BASE)), env);
        expect(response.status).toBe(500);
        expect(await response.text()).toBe("the log is not configured: signer key must start with PRIVATE+KEY+\n");
        const restarted = durableObject({ ...env, LOG_PRIVATE_KEY: freshKeys().signerKey });
        const added = await restarted.fetch(new Request(new URL("add", BASE), { method: "POST", body: "a" }));
        expect(await added.text()).toBe("0\n");
      },
      { LOG_PRIVATE_KEY: "not a key" },
    ));

  it("retries opening the log after a failure, such as another writer holding the lease", () =>
    withHarness(async ({ env, durableObject }) => {
      const rival = durableObject(env);
      await rival.fetch(new Request(new URL("checkpoint", BASE)));
      const busy = durableObject(env);
      const refused = await busy.fetch(new Request(new URL("checkpoint", BASE)));
      expect(refused.status).toBe(503);
      expect(await refused.text()).toBe("the log is not available, try again\n");
      await rival.close();
      const accepted = await busy.fetch(new Request(new URL("add", BASE), { method: "POST", body: "a" }));
      expect(accepted.status).toBe(200);
    }));
});
