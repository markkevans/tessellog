import {
  describeCoordinator,
  describeObjectStore,
  describePayloadCoordinator,
  describeSharedCoordinator,
} from "@tessellog/driver-conformance";
import { describe, expect, it } from "vitest";
import { createD1AntispamStore, createD1Coordinator, createR2ObjectStore } from "../src/index.js";
import { freshCloudflare, withCloudflare, type Cloudflare } from "./fixtures/miniflare.js";

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

describeObjectStore("the R2 object store on Miniflare", async () => {
  const { bucket, dispose } = await freshCloudflare();
  return { subject: createR2ObjectStore({ bucket }), cleanup: dispose };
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
