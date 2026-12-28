import { describe, expect, it } from "vitest";
import { aPending, anEvent, stores } from "./fixtures/stores.js";

describe.each(stores)("the %s evidence store's events", (_, withStore) => {
  it("knows nothing about a session it has never seen", () =>
    withStore(async (store) => {
      expect(await store.read("s-9")).toBeUndefined();
    }));

  it("refuses to overwrite an event it already holds", () =>
    withStore(async (store) => {
      await store.save("s-1", anEvent(0));
      await expect(store.save("s-1", { ...anEvent(0), record: "{}" })).rejects.toEqual(new RangeError("session s-1 already has event 0"));
      expect(await store.read("s-1")).toEqual([anEvent(0)]);
    }));

  it("hands back events in sequence order, whatever order they were saved in", () =>
    withStore(async (store) => {
      await store.save("s-1", anEvent(1));
      await store.save("s-1", anEvent(0));
      expect(await store.read("s-1")).toEqual([anEvent(0), anEvent(1)]);
    }));

  it("knows nothing of a session whose only pending event was cleared", () =>
    withStore(async (store) => {
      await store.savePending("s-1", aPending(0));
      await store.clearPending("s-1");
      expect(await store.read("s-1")).toBeUndefined();
    }));

  it("reads and forgets every event of a session, despite gaps in its numbering, and keeps the others", () =>
    withStore(async (store) => {
      await Promise.all([0, 2, 1_000_000_000].map((sequence) => store.save("s-1", anEvent(sequence))));
      await store.save("s-10", anEvent(0));
      expect(await store.read("s-1")).toEqual([anEvent(0), anEvent(2), anEvent(1_000_000_000)]);
      await store.forget("s-1");
      expect([await store.read("s-1"), await store.read("s-10")]).toEqual([undefined, [anEvent(0)]]);
    }));
});

describe.each(stores)("the %s evidence store's pending event", (_, withStore) => {
  it("holds one pending event per session, apart from the saved ones", () =>
    withStore(async (store) => {
      await store.save("s-1", anEvent(0));
      await store.savePending("s-1", aPending(1));
      expect(await store.readPending("s-1")).toEqual(aPending(1));
      expect(await store.read("s-1")).toEqual([anEvent(0)]);
      expect(await store.readPending("s-2")).toBeUndefined();
    }));

  it("replaces the pending event when a retry saves another", () =>
    withStore(async (store) => {
      await store.savePending("s-1", aPending(1));
      await store.savePending("s-1", { ...aPending(1), record: "{\"retried\":true}" });
      expect((await store.readPending("s-1"))?.record).toBe("{\"retried\":true}");
    }));

  it("clears the pending event, and forgets it with the session", () =>
    withStore(async (store) => {
      await store.savePending("s-1", aPending(0));
      await store.clearPending("s-1");
      expect(await store.readPending("s-1")).toBeUndefined();
      await store.savePending("s-1", aPending(0));
      await store.forget("s-1");
      expect(await store.readPending("s-1")).toBeUndefined();
    }));
});
