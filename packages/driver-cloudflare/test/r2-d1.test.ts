import {
  describeCoordinator,
  describeObjectStore,
  describePayloadCoordinator,
  describeSharedCoordinator,
} from "@tessellog/driver-conformance";
import { describe, expect, it } from "vitest";
import { createD1AntispamStore, createD1Coordinator, createR2ObjectStore, type R2BucketLike } from "../src/index.js";
import { freshCloudflare, withCloudflare, type Cloudflare } from "./fixtures/miniflare.js";

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

describeObjectStore("the R2 object store on Miniflare", async () => {
  const { bucket, dispose } = await freshCloudflare();
  return { subject: createR2ObjectStore({ bucket }), cleanup: dispose };
});

const racedBy = (bucket: R2BucketLike, rival: Uint8Array): R2BucketLike => ({
  get: (key) => bucket.get(key),
  put: async (key, value, options) => {
    await bucket.put(key, rival);
    return bucket.put(key, value, options);
  },
  delete: (keys) => bucket.delete(keys),
});

describe("replacing an R2 object while another write races it", () => {
  it.each<[string, Uint8Array | undefined]>([
    ["creating it", undefined],
    ["replacing it", bytes("first")],
  ])("reports a lost race when another writer gets in first while %s", (_, expected) =>
    withCloudflare(async ({ bucket }) => {
      await (expected === undefined ? Promise.resolve() : bucket.put("checkpoint", expected));
      const store = createR2ObjectStore({ bucket: racedBy(bucket, bytes("rival")) });
      expect(await store.replace("checkpoint", bytes("mine"), expected)).toBe(false);
      expect(await createR2ObjectStore({ bucket }).get("checkpoint")).toEqual(bytes("rival"));
    }),
  );
});

describe("deleting many R2 objects", () => {
  it("sends each key once, in calls of at most 1,000 keys", () =>
    withCloudflare(async ({ bucket }) => {
      const calls: (readonly string[])[] = [];
      const store = createR2ObjectStore({
        bucket: {
          get: (key) => bucket.get(key),
          put: (key, value, options) => bucket.put(key, value, options),
          delete: async (keys) => {
            calls.push(typeof keys === "string" ? [keys] : keys);
            await bucket.delete(keys);
          },
        },
      });
      const keys = Array.from({ length: 1001 }, (_, i) => `tile/0/${i}`);
      await store.deleteMany(keys);
      expect([...calls.map((call) => call.length)].sort((a, b) => a - b)).toEqual([1, 1000]);
      expect([...calls.flat()].sort()).toEqual([...keys].sort());
    }));
});

describeCoordinator("the D1 coordinator on Miniflare", async () => {
  const { bucket, db, dispose } = await freshCloudflare();
  return {
    subject: await createD1Coordinator({ db, payloads: createR2ObjectStore({ bucket }) }),
    cleanup: dispose,
  };
});

describeSharedCoordinator("the D1 coordinator on Miniflare", async () => {
  const { bucket, db, dispose } = await freshCloudflare();
  const payloads = createR2ObjectStore({ bucket });
  const open = () => createD1Coordinator({ db, payloads });
  return { subject: await open(), another: open, cleanup: dispose };
});

describePayloadCoordinator("the D1 coordinator on Miniflare", async () => {
  const { bucket, db, dispose } = await freshCloudflare();
  const payloads = createR2ObjectStore({ bucket });
  return {
    openWith: (wrap) => createD1Coordinator({ db, payloads: wrap(payloads) }),
    missingBatchError: /^missing sequenced batch /,
    corruptBatchError: /^corrupt sequenced batch /,
    cleanup: dispose,
  };
});

describe("forgetting integrated batches in D1", () => {
  it("deletes each fully integrated batch's entries from R2, and keeps the rest", () =>
    withCloudflare(async ({ bucket, db }) => {
      const payloads = createR2ObjectStore({ bucket });
      const keys: string[] = [];
      const coordinator = await createD1Coordinator({
        db,
        payloads: {
          ...payloads,
          put: async (key, data) => {
            keys.push(key);
            await payloads.put(key, data);
          },
        },
      });
      await coordinator.sequence([bytes("a")]);
      await coordinator.sequence([bytes("b"), bytes("c")]);
      await coordinator.forgetSequencedBefore(1n);
      expect([await payloads.get(keys[0] ?? ""), await payloads.get(keys[1] ?? "")]).toEqual([undefined, expect.any(Uint8Array)]);
    }));
});

describe("upgrading a D1 database written by an older version", () => {
  it("adds the hash column, and still reads a batch sequenced before it existed", () =>
    withCloudflare(async ({ bucket, db }) => {
      await db.prepare("CREATE TABLE tessellog_batches (first_index INTEGER PRIMARY KEY, count INTEGER NOT NULL, payload TEXT NOT NULL)").run();
      await createR2ObjectStore({ bucket }).put(".state/sequenced/old", Uint8Array.of(0, 0, 0, 1, ...bytes("a")));
      await db.prepare("INSERT INTO tessellog_batches (first_index, count, payload) VALUES (0, 1, '.state/sequenced/old')").run();
      const coordinator = await createD1Coordinator({ db, payloads: createR2ObjectStore({ bucket }) });
      expect(await coordinator.readSequenced(0n)).toEqual([{ firstIndex: 0n, entries: [bytes("a")] }]);
      await db.prepare("UPDATE tessellog_state SET next = 1 WHERE id = 0").run();
      expect(await coordinator.sequence([bytes("b")])).toBe(1n);
      expect((await coordinator.readSequenced(0n)).map(({ firstIndex }) => firstIndex)).toEqual([0n, 1n]);
    }));
});

describe("refusing damaged D1 sequencing state", () => {
  it("fails to read the tree state when the stored root is damaged", () =>
    withCloudflare(async ({ bucket, db }) => {
      const coordinator = await createD1Coordinator({ db, payloads: createR2ObjectStore({ bucket }) });
      await db.prepare("UPDATE tessellog_state SET root = 'damaged'").run();
      await expect(coordinator.readTreeState()).rejects.toMatchObject({
        name: "ZodError",
        issues: [expect.objectContaining({ path: ["root"], code: "invalid_type" })],
      });
    }));

  it.each(["-1", "1.5"])("fails to read a tree size of %s", (size) =>
    withCloudflare(async ({ bucket, db }) => {
      const coordinator = await createD1Coordinator({ db, payloads: createR2ObjectStore({ bucket }) });
      await db.prepare(`UPDATE tessellog_state SET size = ${size}`).run();
      await expect(coordinator.readTreeState()).rejects.toMatchObject({
        name: "ZodError",
        issues: [expect.objectContaining({ path: ["size"], code: "invalid_format" })],
      });
    }),
  );

  it("fails rather than restarting from zero when the next index is damaged", () =>
    withCloudflare(async ({ bucket, db }) => {
      const coordinator = await createD1Coordinator({ db, payloads: createR2ObjectStore({ bucket }) });
      await db.prepare("UPDATE tessellog_state SET next = 'damaged'").run();
      await expect(coordinator.sequence([bytes("a")])).rejects.toThrow("D1_ERROR: datatype mismatch: SQLITE_MISMATCH");
      expect(await coordinator.readSequenced(0n)).toEqual([]);
    }));
});

const BEYOND_DOUBLES = 2n ** 53n + 1n;

const withHugeLog = (test: (log: Cloudflare & { readonly coordinator: Awaited<ReturnType<typeof createD1Coordinator>> }) => Promise<void>) =>
  withCloudflare(async (cloudflare) => {
    const coordinator = await createD1Coordinator({
      db: cloudflare.db,
      payloads: createR2ObjectStore({ bucket: cloudflare.bucket }),
    });
    await cloudflare.db
      .prepare(`UPDATE tessellog_state SET next = ${BEYOND_DOUBLES}, size = ${BEYOND_DOUBLES} WHERE id = 0`)
      .run();
    await test({ ...cloudflare, coordinator });
  });

describe("keeping indices beyond 2^53 exact in D1", () => {
  it("sequences at exact indices", () =>
    withHugeLog(async ({ coordinator }) => {
      expect(await coordinator.sequence([bytes("a")])).toBe(BEYOND_DOUBLES);
      expect(await coordinator.sequence([bytes("b")])).toBe(BEYOND_DOUBLES + 1n);
    }));

  it("reads sequenced entries from an exact index", () =>
    withHugeLog(async ({ coordinator }) => {
      await coordinator.sequence([bytes("a")]);
      await coordinator.sequence([bytes("b")]);
      expect(await coordinator.readSequenced(BEYOND_DOUBLES + 1n)).toEqual([{ firstIndex: BEYOND_DOUBLES + 1n, entries: [bytes("b")] }]);
    }));

  it("forgets only the batches below an exact size", () =>
    withHugeLog(async ({ coordinator }) => {
      await coordinator.sequence([bytes("a")]);
      await coordinator.sequence([bytes("b")]);
      await coordinator.forgetSequencedBefore(BEYOND_DOUBLES + 1n);
      expect(await coordinator.readSequenced(BEYOND_DOUBLES)).toEqual([{ firstIndex: BEYOND_DOUBLES + 1n, entries: [bytes("b")] }]);
    }));

  it("advances the tree state from an exact size", () =>
    withHugeLog(async ({ coordinator }) => {
      const next = { size: BEYOND_DOUBLES + 2n, rootHash: new Uint8Array(32).fill(7) };
      expect(await coordinator.advanceTreeState(BEYOND_DOUBLES - 1n, next)).toBe(false);
      expect(await coordinator.advanceTreeState(BEYOND_DOUBLES, next)).toBe(true);
      expect(await coordinator.readTreeState()).toEqual(next);
    }));

  it("records antispam indices and progress exactly", () =>
    withCloudflare(async ({ db }) => {
      const store = await createD1AntispamStore({ db });
      const identity = new Uint8Array(32).fill(1);
      await store.record([{ identity, index: BEYOND_DOUBLES }], BEYOND_DOUBLES + 1n);
      expect(await store.lookup(identity)).toBe(BEYOND_DOUBLES);
      expect(await store.followedSize()).toBe(BEYOND_DOUBLES + 1n);
    }));
});
