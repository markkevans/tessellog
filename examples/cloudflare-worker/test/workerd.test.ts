import { fileURLToPath } from "node:url";
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import { parseVerifierKey } from "@tessellog/core";
import { build } from "esbuild";
import { Miniflare } from "miniflare";
import { describe, expect, it } from "vitest";
import { freshKeys, ORIGIN, unwrap } from "./fixtures.js";

const bundleWorker = async (): Promise<string> => {
  const result = await build({
    entryPoints: [fileURLToPath(new URL("../src/worker.ts", import.meta.url))],
    bundle: true,
    format: "esm",
    platform: "browser",
    conditions: ["workerd", "worker", "browser"],
    write: false,
    logLevel: "silent",
  });
  const [output] = result.outputFiles;
  if (output === undefined) {
    throw new Error("esbuild produced no output");
  }
  return output.text;
};

describe("the Worker bundle on workerd", () => {
  it(
    "bundles without Node built-ins, adds an entry and serves a verifiable checkpoint",
    async () => {
      const { signerKey, verifierKey } = freshKeys();
      const mf = new Miniflare({
        workers: [
          {
            config: {
              name: "tessellog-log",
              compatibilityDate: "2026-08-01",
              manifest: { mainModule: "worker.js", modules: { "worker.js": { type: "esm", contents: await bundleWorker() } } },
              exports: { LogDurableObject: { type: "durable-object", storage: "legacy-kv" } },
              env: {
                LOG: { type: "durable-object", worker: "tessellog-log", exportName: "LogDurableObject" },
                LOG_BUCKET: { type: "r2" },
                LOG_DB: { type: "d1" },
                LOG_PRIVATE_KEY: { type: "text", value: signerKey },
                LOG_CHECKPOINT_INTERVAL_MS: { type: "text", value: "50" },
              },
            },
          },
        ],
      });
      try {
        const added = await mf.dispatchFetch("https://log.example/add", { method: "POST", body: "hello workerd" });
        expect(await added.text()).toBe("0\n");
        const client = createLogClient({
          fetcher: createHttpFetcher({
            baseUrl: "https://log.example/",
            fetch: async (input) => {
              const response = await mf.dispatchFetch(new Request(input).url);
              return new Response(await response.arrayBuffer(), { status: response.status });
            },
          }),
          origin: ORIGIN,
          logVerifier: unwrap(parseVerifierKey(verifierKey)),
        });
        const { checkpoint } = unwrap(await client.latestCheckpoint());
        expect(checkpoint.size).toBe(1n);
        expect(
          await client.proveInclusion({ entry: new TextEncoder().encode("hello workerd"), index: 0n, checkpoint }),
        ).toEqual({ ok: true, value: undefined });
      } finally {
        await mf.dispose();
      }
    },
    30_000,
  );
});
