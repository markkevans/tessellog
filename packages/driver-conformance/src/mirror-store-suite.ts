import type { BundleAddress, TileAddress } from "@tessellog/core";
import type { MirrorStore } from "@tessellog/witness";
import { describe, expect, it } from "vitest";

export type MirrorStoreHarness = {
  readonly store: MirrorStore;
  readonly cleanup: () => Promise<void>;
};

export type MirrorStoreSetup = () => Promise<MirrorStoreHarness>;

const ORIGIN = "example.com/log";
const OTHER_ORIGIN = "example.com/other";

const bytes = (seed: number, length = 40): Uint8Array => Uint8Array.from({ length }, (_, i) => (seed * 31 + i) & 0xff);

const withStore = async <T>(setup: MirrorStoreSetup, test: (store: MirrorStore) => Promise<T>): Promise<T> => {
  const { store, cleanup } = await setup();
  try {
    return await test(store);
  } finally {
    await cleanup();
  }
};

type CheckpointKind = {
  readonly name: string;
  readonly read: (store: MirrorStore, origin: string) => Promise<Uint8Array | undefined>;
  readonly replace: (store: MirrorStore, origin: string, checkpoint: Uint8Array, replaces: Uint8Array | undefined) => Promise<boolean>;
};

const CHECKPOINT_KINDS: readonly CheckpointKind[] = [
  {
    name: "pending checkpoint",
    read: (store, origin) => store.readPending(origin),
    replace: (store, origin, checkpoint, replaces) => store.replacePending(origin, checkpoint, replaces),
  },
  {
    name: "mirror checkpoint",
    read: (store, origin) => store.readCheckpoint(origin),
    replace: (store, origin, checkpoint, replaces) => store.replaceCheckpoint(origin, checkpoint, replaces),
  },
];

const TILES: readonly TileAddress[] = [
  { level: 0, index: 0n, width: 256 },
  { level: 0, index: 0n, width: 17 },
  { level: 1, index: 0n, width: 256 },
  { level: 0, index: 1n, width: 256 },
  { level: 3, index: 1_234_567n, width: 9 },
  { level: 0, index: 2n ** 40n + 5n, width: 256 },
];

const BUNDLES: readonly BundleAddress[] = [
  { index: 0n, width: 256 },
  { index: 0n, width: 17 },
  { index: 1n, width: 256 },
  { index: 2n ** 40n + 5n, width: 1 },
];

export const describeMirrorStore = (name: string, setup: MirrorStoreSetup): void => {
  describe(`${name} conforms to the MirrorStore contract`, () => {
    it("knows nothing about a log it has never mirrored", () =>
      withStore(setup, async (store) => {
        expect(await store.readPending(ORIGIN)).toBeUndefined();
        expect(await store.readCheckpoint(ORIGIN)).toBeUndefined();
        expect(await store.readTile(ORIGIN, { level: 0, index: 0n, width: 256 })).toBeUndefined();
        expect(await store.readEntryBundle(ORIGIN, { index: 0n, width: 256 })).toBeUndefined();
      }));

    CHECKPOINT_KINDS.forEach(({ name: kind, read, replace }) => {
      it(`records the first ${kind} only when replacing nothing`, () =>
        withStore(setup, async (store) => {
          expect(await replace(store, ORIGIN, bytes(1), bytes(9))).toBe(false);
          expect(await read(store, ORIGIN)).toBeUndefined();
          expect(await replace(store, ORIGIN, bytes(1), undefined)).toBe(true);
          expect(await read(store, ORIGIN)).toEqual(bytes(1));
        }));

      it(`replaces the ${kind} only when given the stored bytes`, () =>
        withStore(setup, async (store) => {
          await replace(store, ORIGIN, bytes(1), undefined);
          expect(await replace(store, ORIGIN, bytes(2), bytes(1))).toBe(true);
          expect(await replace(store, ORIGIN, bytes(3), bytes(1))).toBe(false);
          expect(await replace(store, ORIGIN, bytes(3), undefined)).toBe(false);
          expect(await replace(store, ORIGIN, bytes(3), bytes(2, 39))).toBe(false);
          expect(await read(store, ORIGIN)).toEqual(bytes(2));
        }));

      it(`lets exactly one of several concurrent replacements of the ${kind} win`, () =>
        withStore(setup, async (store) => {
          await replace(store, ORIGIN, bytes(1), undefined);
          const seeds = [2, 3, 4, 5, 6];
          const outcomes = await Promise.all(seeds.map((seed) => replace(store, ORIGIN, bytes(seed), bytes(1))));
          const winners = seeds.filter((_, i) => outcomes[i]);
          expect(winners).toHaveLength(1);
          expect(await read(store, ORIGIN)).toEqual(bytes(winners[0] ?? -1));
        }));
    });

    it("keeps the pending and mirror checkpoints apart", () =>
      withStore(setup, async (store) => {
        await store.replacePending(ORIGIN, bytes(1), undefined);
        expect(await store.readCheckpoint(ORIGIN)).toBeUndefined();
        expect(await store.replaceCheckpoint(ORIGIN, bytes(2), bytes(1))).toBe(false);
        expect(await store.replaceCheckpoint(ORIGIN, bytes(2), undefined)).toBe(true);
        expect(await store.readPending(ORIGIN)).toEqual(bytes(1));
        expect(await store.readCheckpoint(ORIGIN)).toEqual(bytes(2));
      }));

    it("reads back every tile it wrote, at any level, index and width", () =>
      withStore(setup, async (store) => {
        await Promise.all(TILES.map((address, i) => store.writeTile(ORIGIN, address, bytes(i, address.width * 32))));
        const read = await Promise.all(TILES.map((address) => store.readTile(ORIGIN, address)));
        expect(read).toEqual(TILES.map((address, i) => bytes(i, address.width * 32)));
      }));

    it("reads back every entry bundle it wrote, at any index and width", () =>
      withStore(setup, async (store) => {
        await Promise.all(BUNDLES.map((address, i) => store.writeEntryBundle(ORIGIN, address, bytes(i, 100 + i))));
        const read = await Promise.all(BUNDLES.map((address) => store.readEntryBundle(ORIGIN, address)));
        expect(read).toEqual(BUNDLES.map((_, i) => bytes(i, 100 + i)));
      }));

    it("keeps tiles and entry bundles at the same index apart", () =>
      withStore(setup, async (store) => {
        await store.writeTile(ORIGIN, { level: 0, index: 0n, width: 1 }, bytes(1, 32));
        expect(await store.readEntryBundle(ORIGIN, { index: 0n, width: 1 })).toBeUndefined();
        await store.writeEntryBundle(ORIGIN, { index: 0n, width: 1 }, bytes(2, 10));
        expect(await store.readTile(ORIGIN, { level: 0, index: 0n, width: 1 })).toEqual(bytes(1, 32));
      }));

    it("accepts the same tile and entry bundle written again, as concurrent uploads do", () =>
      withStore(setup, async (store) => {
        const tile = { level: 0, index: 0n, width: 256 };
        const bundle = { index: 0n, width: 256 };
        await Promise.all([1, 2, 3].map(() => store.writeTile(ORIGIN, tile, bytes(1, 8192))));
        await Promise.all([1, 2, 3].map(() => store.writeEntryBundle(ORIGIN, bundle, bytes(2, 500))));
        expect(await store.readTile(ORIGIN, tile)).toEqual(bytes(1, 8192));
        expect(await store.readEntryBundle(ORIGIN, bundle)).toEqual(bytes(2, 500));
      }));

    it("keeps logs apart, including origins that differ only in characters unsafe for file names", () =>
      withStore(setup, async (store) => {
        const origins = [ORIGIN, OTHER_ORIGIN, "example.com/a/b", "example.com/a_b", "example.com/a\\b", ""];
        const tile = { level: 0, index: 0n, width: 1 };
        const bundle = { index: 0n, width: 1 };
        await Promise.all(
          origins.map(async (origin, i) => {
            await store.replacePending(origin, bytes(i), undefined);
            await store.replaceCheckpoint(origin, bytes(i + 10), undefined);
            await store.writeTile(origin, tile, bytes(i + 20, 32));
            await store.writeEntryBundle(origin, bundle, bytes(i + 30, 8));
          }),
        );
        const read = await Promise.all(
          origins.map(async (origin) => [
            await store.readPending(origin),
            await store.readCheckpoint(origin),
            await store.readTile(origin, tile),
            await store.readEntryBundle(origin, bundle),
          ]),
        );
        expect(read).toEqual(origins.map((_, i) => [bytes(i), bytes(i + 10), bytes(i + 20, 32), bytes(i + 30, 8)]));
      }));

    it("keeps what it was given when the caller reuses its buffers", () =>
      withStore(setup, async (store) => {
        const checkpoint = bytes(1);
        const tile = bytes(2, 32);
        const bundle = bytes(3, 8);
        await store.replacePending(ORIGIN, checkpoint, undefined);
        await store.replaceCheckpoint(ORIGIN, checkpoint, undefined);
        await store.writeTile(ORIGIN, { level: 0, index: 0n, width: 1 }, tile);
        await store.writeEntryBundle(ORIGIN, { index: 0n, width: 1 }, bundle);
        [checkpoint, tile, bundle].forEach((buffer) => buffer.fill(0));
        expect(await store.readPending(ORIGIN)).toEqual(bytes(1));
        expect(await store.readCheckpoint(ORIGIN)).toEqual(bytes(1));
        expect(await store.readTile(ORIGIN, { level: 0, index: 0n, width: 1 })).toEqual(bytes(2, 32));
        expect(await store.readEntryBundle(ORIGIN, { index: 0n, width: 1 })).toEqual(bytes(3, 8));
      }));
  });
};
