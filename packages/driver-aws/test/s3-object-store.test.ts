import { describeObjectStore } from "@tessellog/driver-conformance";
import { describe, expect, it } from "vitest";
import { createS3ObjectStore } from "../src/index.js";
import { flociS3, freshBucket } from "./fixtures/floci.js";

describeObjectStore("the S3 object store on Floci", async () => {
  const client = flociS3();
  try {
    const bucket = await freshBucket(client);
    return { subject: createS3ObjectStore({ client, bucket }), cleanup: async () => client.destroy() };
  } catch (error) {
    client.destroy();
    throw error;
  }
});

describe("surfacing S3 failures", () => {
  it("passes on errors other than a missing key", async () => {
    const client = flociS3();
    try {
      const store = createS3ObjectStore({ client, bucket: "tessellog-bucket-that-does-not-exist" });
      await expect(store.get("checkpoint")).rejects.toMatchObject({ name: "NoSuchBucket" });
    } finally {
      client.destroy();
    }
  });
});

describe("surfacing failed S3 batch deletes", () => {
  it("reports objects S3 could not delete", async () => {
    const client = flociS3();
    try {
      const store = createS3ObjectStore({ client, bucket: await freshBucket(client) });
      client.middlewareStack.add(
        (next) => async (args) => {
          const result = await next(args);
          return { ...result, output: { ...result.output, Errors: [{ Key: "tile/0/000.p/1", Code: "AccessDenied" }] } };
        },
        { step: "initialize" },
      );
      await expect(store.deleteMany(["tile/0/000.p/1"])).rejects.toThrow(
        "could not delete 1 objects, first tile/0/000.p/1: AccessDenied",
      );
    } finally {
      client.destroy();
    }
  });
});

const failConditionalPuts = (client: ReturnType<typeof flociS3>, name: string): void => {
  client.middlewareStack.add(
    (next) => async (args) => {
      if (typeof args.input === "object" && args.input !== null && ("IfMatch" in args.input || "IfNoneMatch" in args.input)) {
        throw Object.assign(new Error(name), { name });
      }
      return next(args);
    },
    { step: "initialize" },
  );
};

describe("replacing an object while another write races it", () => {
  it.each(["PreconditionFailed", "ConditionalRequestConflict"])("reports %s as a lost race, not a failure", async (name) => {
    const client = flociS3();
    try {
      const store = createS3ObjectStore({ client, bucket: await freshBucket(client) });
      failConditionalPuts(client, name);
      expect(await store.replace("checkpoint", new TextEncoder().encode("new"), undefined)).toBe(false);
    } finally {
      client.destroy();
    }
  });

  it("passes on other errors from a conditional put", async () => {
    const client = flociS3();
    try {
      const store = createS3ObjectStore({ client, bucket: await freshBucket(client) });
      failConditionalPuts(client, "AccessDenied");
      await expect(store.replace("checkpoint", new TextEncoder().encode("new"), undefined)).rejects.toMatchObject({ name: "AccessDenied" });
    } finally {
      client.destroy();
    }
  });
});
