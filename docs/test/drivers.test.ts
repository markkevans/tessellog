import { CreateBucketCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import type { Appender } from "@tessellog/appender";
import { createMemoryCoordinator, type Lease } from "@tessellog/driver-object-store";
import { describeLogDriver, describeObjectStore } from "@tessellog/driver-conformance";
import { openCheckpoint, signerFromKey, verifierFromKey } from "@tessellog/core";
import { Miniflare } from "miniflare";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLogOnAws } from "../snippets/drivers/aws.js";
import { openLogOnCloudflare } from "../snippets/drivers/cloudflare.js";
import { bucketStore, openDriver } from "../snippets/drivers/object-store.js";
import "../snippets/drivers/conformance.js";
import { flociDynamo, flociS3, removeBucket, removeTable, useFloci } from "./fixtures/floci.js";
import { logKeys, ORIGIN } from "./fixtures/served-log.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

const sameBytes = (a: Uint8Array | undefined, b: Uint8Array | undefined): boolean =>
  a === undefined || b === undefined ? a === b : Buffer.from(a).equals(b);

const memoryBucket = () => {
  const objects = new Map<string, Uint8Array>();
  const write = async (key: string, value: Uint8Array): Promise<void> => {
    objects.set(key, Uint8Array.from(value));
  };
  return {
    read: async (key: string) => objects.get(key),
    write,
    writeIfAbsent: async (key: string, value: Uint8Array) => !objects.has(key) && (await write(key, value), true),
    writeIfUnchanged: async (key: string, value: Uint8Array, expected: Uint8Array | undefined) =>
      sameBytes(objects.get(key), expected) && (await write(key, value), true),
    remove: async (keys: readonly string[]) => keys.forEach((key) => objects.delete(key)),
    keysStartingWith: async (prefix: string) => [...objects.keys()].filter((key) => key.startsWith(prefix)).sort(),
  };
};

const heldLease: Lease = { renew: async () => undefined, release: async () => undefined };

describeObjectStore("the drivers guide's bucket adapter", async () => ({ subject: bucketStore(memoryBucket()), cleanup: async () => undefined }));

describeLogDriver("the drivers guide's leased driver on the bucket adapter", async () => {
  const driver = openDriver(memoryBucket(), createMemoryCoordinator(), heldLease);
  return { driver, cleanup: () => driver.close() };
});

const publishesAVerifiedCheckpoint = async (
  open: (signerKey: string) => Promise<{ readonly driver: { readonly close: () => Promise<void> }; readonly appender: Appender }>,
  readCheckpoint: () => Promise<Uint8Array | undefined>,
): Promise<void> => {
  const { signerKey, verifierKey } = logKeys();
  const { driver, appender } = await open(signerKey);
  try {
    await appender.awaitPublication((await appender.add(new TextEncoder().encode("stored in the cloud"))).index);
  } finally {
    await appender.shutdown();
    await driver.close();
  }
  const stored = await readCheckpoint();
  if (stored === undefined) throw new Error("no checkpoint was stored");
  const opened = await openCheckpoint({ message: stored, origin: ORIGIN, logVerifier: verifierFromKey(verifierKey) });
  expect(opened.ok && opened.value.checkpoint.size).toBe(1n);
};

describe("the drivers guide's AWS log", () => {
  it("creates its table, then stores a log in S3 that publishes a signed checkpoint", async () => {
    const s3 = flociS3("eu-west-2");
    const dynamo = flociDynamo("eu-west-2");
    try {
      await Promise.all([removeBucket(s3, "my-log-tiles"), removeTable(dynamo, "my-log")]);
      await s3.send(new CreateBucketCommand({ Bucket: "my-log-tiles", CreateBucketConfiguration: { LocationConstraint: "eu-west-2" } }));
      useFloci();
      await publishesAVerifiedCheckpoint(
        (signerKey) => openLogOnAws(signerFromKey(signerKey)),
        async () => (await s3.send(new GetObjectCommand({ Bucket: "my-log-tiles", Key: "checkpoint" }))).Body?.transformToByteArray(),
      );
    } finally {
      s3.destroy();
      dynamo.destroy();
    }
  }, 60_000);
});

describe("the drivers guide's Cloudflare log", () => {
  it("stores a log in R2 and D1 that publishes a signed checkpoint", async () => {
    const mf = new Miniflare({
      workers: [
        {
          config: {
            name: "docs",
            compatibilityDate: "2026-08-01",
            manifest: {
              mainModule: "index.js",
              modules: { "index.js": { type: "esm", contents: "export default { fetch() { return new Response('docs') } }" } },
            },
            env: { LOG_BUCKET: { type: "r2" }, LOG_DB: { type: "d1" } },
          },
        },
      ],
    });
    try {
      const env = { LOG_BUCKET: await mf.getR2Bucket("LOG_BUCKET"), LOG_DB: await mf.getD1Database("LOG_DB") };
      await publishesAVerifiedCheckpoint(
        (signerKey) => openLogOnCloudflare(env, signerFromKey(signerKey)),
        async () => {
          const object = await env.LOG_BUCKET.get("checkpoint");
          return object === null ? undefined : new Uint8Array(await object.arrayBuffer());
        },
      );
    } finally {
      await mf.dispose();
    }
  }, 60_000);
});
