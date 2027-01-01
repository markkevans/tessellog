import { describeCoordinator, describeLogDriver, describeObjectStore } from "@tessellog/driver-conformance";
import { encodeBundle, entriesPath as tlogEntriesPath, type BundleAddress } from "@tessellog/core";
import type { ObjectStore } from "@tessellog/appender/internal";
import { describe, expect, it } from "vitest";
import {
  createMemoryCoordinator,
  createMemoryObjectStore,
  createObjectStoreDriver,
} from "../src/index.js";

const noCleanup = async (): Promise<void> => undefined;

const forgottenBefore = (size: bigint): RangeError =>
  new RangeError(`cannot read sequenced entries from 0: entries before ${size} have been collected`);

describeObjectStore("the memory object store", async () => ({
  subject: createMemoryObjectStore(),
  cleanup: noCleanup,
}));

describeCoordinator("the memory coordinator", async () => ({
  subject: createMemoryCoordinator(),
  cleanup: noCleanup,
}));

describe("reading sequenced entries from the memory coordinator after forgetting them", () => {
  it("refuses a read from below the forgotten size", async () => {
    const coordinator = createMemoryCoordinator();
    await coordinator.sequence([new TextEncoder().encode("a"), new TextEncoder().encode("b")]);
    await coordinator.sequence([new TextEncoder().encode("c")]);
    await coordinator.forgetSequencedBefore(2n);
    await expect(coordinator.readSequenced(0n)).rejects.toEqual(forgottenBefore(2n));
  });
});

describeLogDriver("the object-store driver on memory stores", async () => ({
  driver: createObjectStoreDriver({
    objects: createMemoryObjectStore(),
    coordinator: createMemoryCoordinator(),
  }),
  cleanup: noCleanup,
}));

describe("laying out objects in the store", () => {
  it("stores tiles, bundles and checkpoints at tlog-tiles keys", async () => {
    const objects = createMemoryObjectStore();
    const driver = createObjectStoreDriver({ objects, coordinator: createMemoryCoordinator() });
    const hashes = new Uint8Array(32).fill(3);
    await driver.writeIntegration({
      fromSize: 0n,
      size: 1n,
      rootHash: hashes,
      tiles: [{ level: 0, index: 0n, width: 1, hashes }],
      bundles: [{ index: 0n, width: 1, data: Uint8Array.of(0, 1, 9) }],
    });
    await driver.writeCheckpoint(Uint8Array.of(7), undefined);
    expect(await objects.get("tile/0/000.p/1")).toEqual(hashes);
    expect(await objects.get("tile/entries/000.p/1")).toEqual(Uint8Array.of(0, 1, 9));
    expect(await objects.get("checkpoint")).toEqual(Uint8Array.of(7));
  });
});

describe("choosing where entry bundles live", () => {
  it("stores bundles under a custom entries path", async () => {
    const objects = createMemoryObjectStore();
    const driver = createObjectStoreDriver({
      objects,
      coordinator: createMemoryCoordinator(),
      entriesPath: ({ index }) => `custom/${index}`,
    });
    await driver.writeIntegration({
      fromSize: 0n,
      size: 1n,
      rootHash: new Uint8Array(32),
      tiles: [],
      bundles: [{ index: 0n, width: 1, data: Uint8Array.of(5) }],
    });
    expect(await objects.get("custom/0")).toEqual(Uint8Array.of(5));
  });
});

const oneEntryIntegration = (hashes: Uint8Array) => ({
  fromSize: 0n,
  size: 1n,
  rootHash: hashes,
  tiles: [{ level: 0, index: 0n, width: 1, hashes }],
  bundles: [{ index: 0n, width: 1, data: encodeBundle([Uint8Array.of(1)]) }],
});

const lockedAfterPlanting = (objects: ObjectStore, refusal: Error): ObjectStore => ({
  ...objects,
  create: async (key, data) => ((await objects.get(key)) === undefined ? objects.create(key, data) : Promise.reject(refusal)),
});

describe("never rewriting a published tile or bundle", () => {
  it.each([
    ["tile", "tile/0/000.p/1", new Uint8Array(32).fill(9)],
    ["entry bundle", "tile/entries/000.p/1", encodeBundle([Uint8Array.of(7)])],
  ])("refuses to replace a stored %s with different content", async (_, key, planted) => {
    const objects = createMemoryObjectStore();
    await objects.put(key, planted);
    const driver = createObjectStoreDriver({ objects, coordinator: createMemoryCoordinator() });
    await expect(driver.writeIntegration(oneEntryIntegration(new Uint8Array(32).fill(1)))).rejects.toEqual(
      new Error(`refusing to replace ${key}, which already holds different content`),
    );
    expect([(await driver.readTreeState()).size, await objects.get(key)]).toEqual([0n, planted]);
  });

  it("accepts a tile and bundle already stored with the same content, as after a crash part-way through", async () => {
    const objects = createMemoryObjectStore();
    const update = oneEntryIntegration(new Uint8Array(32).fill(1));
    await objects.put("tile/0/000.p/1", update.tiles[0]?.hashes ?? new Uint8Array());
    await objects.put("tile/entries/000.p/1", update.bundles[0]?.data ?? new Uint8Array());
    const driver = createObjectStoreDriver({ objects, coordinator: createMemoryCoordinator() });
    await driver.writeIntegration(update);
    expect((await driver.readTreeState()).size).toBe(1n);
  });

  it("accepts an object the store refuses to rewrite, as a bucket lock does, when it holds the same content", async () => {
    const objects = createMemoryObjectStore();
    const update = oneEntryIntegration(new Uint8Array(32).fill(1));
    await objects.put("tile/0/000.p/1", update.tiles[0]?.hashes ?? new Uint8Array());
    const locked = lockedAfterPlanting(objects, new Error("ObjectLockedByBucketPolicy"));
    const driver = createObjectStoreDriver({ objects: locked, coordinator: createMemoryCoordinator() });
    await driver.writeIntegration(update);
    expect((await driver.readTreeState()).size).toBe(1n);
  });

  it("passes on the store's refusal when the object holds different content", async () => {
    const objects = createMemoryObjectStore();
    await objects.put("tile/0/000.p/1", new Uint8Array(32).fill(9));
    const refusal = new Error("ObjectLockedByBucketPolicy");
    const driver = createObjectStoreDriver({ objects: lockedAfterPlanting(objects, refusal), coordinator: createMemoryCoordinator() });
    await expect(driver.writeIntegration(oneEntryIntegration(new Uint8Array(32).fill(1)))).rejects.toBe(refusal);
  });
});

describe("keeping partial tiles, for storage that locks them", () => {
  const collectedAfterFillingATile = async (keepPartialTiles: boolean) => {
    const objects = createMemoryObjectStore();
    const coordinator = createMemoryCoordinator();
    const driver = createObjectStoreDriver({ objects, coordinator, keepPartialTiles });
    await objects.put("tile/0/000.p/1", new Uint8Array(32));
    await coordinator.sequence(Array.from({ length: 256 }, (_, i) => new TextEncoder().encode(`e${i}`)));
    await driver.collectGarbage(256n);
    return { partial: await objects.get("tile/0/000.p/1"), sequenced: await coordinator.readSequenced(0n).catch((error: unknown) => error) };
  };

  it("still clears integrated entries from the sequencing state", async () => {
    const { partial, sequenced } = await collectedAfterFillingATile(true);
    expect([partial, sequenced]).toEqual([new Uint8Array(32), forgottenBefore(256n)]);
  });

  it("deletes partial tiles of filled tiles by default", async () => {
    const { partial, sequenced } = await collectedAfterFillingATile(false);
    expect([partial, sequenced]).toEqual([undefined, forgottenBefore(256n)]);
  });
});

describe("turning keepPartialTiles off later", () => {
  it("leaves the partial tiles it skipped, because collection has already moved past them", async () => {
    const objects = createMemoryObjectStore();
    const coordinator = createMemoryCoordinator();
    await objects.put("tile/0/000.p/1", new Uint8Array(32));
    await coordinator.sequence(Array.from({ length: 512 }, (_, i) => new TextEncoder().encode(`e${i}`)));
    await createObjectStoreDriver({ objects, coordinator, keepPartialTiles: true }).collectGarbage(256n);
    await objects.put("tile/0/001.p/1", new Uint8Array(32));
    await createObjectStoreDriver({ objects, coordinator }).collectGarbage(512n);
    expect([await objects.get("tile/0/000.p/1"), await objects.get("tile/0/001.p/1")]).toEqual([new Uint8Array(32), undefined]);
  });
});

describe("collecting partial bundles at a custom entries path", () => {
  it("deletes them once their bundle is full", async () => {
    const objects = createMemoryObjectStore();
    const coordinator = createMemoryCoordinator();
    const entriesPath = (address: BundleAddress): string => `tile/data/${tlogEntriesPath(address).slice("tile/entries/".length)}`;
    await objects.put("tile/data/000.p/3", new Uint8Array(3));
    await createObjectStoreDriver({ objects, coordinator, entriesPath }).collectGarbage(256n);
    expect(await objects.get("tile/data/000.p/3")).toBeUndefined();
  });
});

describe("a damaged garbage collection mark", () => {
  const collectingAfter = async (stored: string) => {
    const objects = createMemoryObjectStore();
    const coordinator = createMemoryCoordinator();
    await coordinator.sequence(["a", "b", "c"].map((text) => new TextEncoder().encode(text)));
    await objects.put(".state/gc", new TextEncoder().encode(stored));
    const error = await createObjectStoreDriver({ objects, coordinator }).collectGarbage(3n).then(() => undefined, (rejected: unknown) => rejected);
    return { error, sequenced: await coordinator.readSequenced(0n).catch((refused: unknown) => refused) };
  };

  it.each(["", "-1\n", "12x\n", "007\n", "0x10\n", "3", "3\n\n"])("still clears integrated entries, then reports %j in .state/gc", async (stored) => {
    expect(await collectingAfter(stored)).toEqual({
      error: new Error("corrupt .state/gc: restore it, or delete it to collect partial tiles from the start"),
      sequenced: forgottenBefore(3n),
    });
  });

  it("reports a mark beyond the size being collected, which would leave partial tiles uncollected", async () => {
    expect(await collectingAfter("1000000\n")).toEqual({
      error: new Error(".state/gc says 1000000 entries were collected, more than the 3 being collected now: restore it, or delete it to collect partial tiles from the start"),
      sequenced: forgottenBefore(3n),
    });
  });

  it("records how far it collected in the same format as the POSIX driver", async () => {
    const objects = createMemoryObjectStore();
    await createObjectStoreDriver({ objects, coordinator: createMemoryCoordinator() }).collectGarbage(3n);
    expect(new TextDecoder().decode(await objects.get(".state/gc"))).toBe("3\n");
  });
});
