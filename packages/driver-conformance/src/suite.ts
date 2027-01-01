import { createAppender } from "@tessellog/appender";
import type { LogDriver } from "@tessellog/appender/driver";
import {
  encodeBundle,
  leafHash,
  rootHash,
} from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { checkLogInvariants } from "./fault-injection.js";
import { using } from "./harness.js";
import { indexedEntries, indexedFrom } from "./sequenced.js";
import { TEST_ORIGIN, testSigner, testVerifier } from "./keys.js";

export type DriverHarness = {
  readonly driver: LogDriver;
  readonly cleanup: () => Promise<void>;
};

export type DriverSetup = () => Promise<DriverHarness>;

const entry = (i: number): Uint8Array => new TextEncoder().encode(`conformance entry ${i}`);

const END_TO_END_TIMEOUT_MS = 20_000;

export const describeLogDriver = (name: string, setup: DriverSetup): void => {
  describe(`${name} conforms to the LogDriver contract`, () => {
    it("assigns contiguous indices across sequenced batches", () =>
      using(setup, async ({ driver }) => {
        expect(await driver.sequence([entry(0), entry(1)])).toBe(0n);
        expect(await driver.sequence([entry(2)])).toBe(2n);
      }));

    it("reserves no indices for an empty batch", () =>
      using(setup, async ({ driver }) => {
        await driver.sequence([entry(0)]);
        expect(await driver.sequence([])).toBe(1n);
        expect(await driver.sequence([entry(1)])).toBe(1n);
        expect(indexedFrom(await driver.readSequenced(0n), 0n)).toEqual(indexedEntries(0n, [entry(0), entry(1)]));
      }));

    it("reads back sequenced entries in index order", () =>
      using(setup, async ({ driver }) => {
        await driver.sequence([entry(0), entry(1)]);
        await driver.sequence([entry(2)]);
        expect(indexedFrom(await driver.readSequenced(1n), 1n)).toEqual(indexedEntries(1n, [entry(1), entry(2)]));
      }));

    it("starts with an empty tree", () =>
      using(setup, async ({ driver }) => {
        expect(await driver.readTreeState()).toEqual({ size: 0n, rootHash: rootHash([]) });
      }));

    it("reports missing tiles, bundles and checkpoints as undefined", () =>
      using(setup, async ({ driver }) => {
        expect(await driver.readTile({ level: 0, index: 0n, width: 1 })).toBeUndefined();
        expect(await driver.readEntryBundle({ index: 0n, width: 1 })).toBeUndefined();
        expect(await driver.readCheckpoint()).toBeUndefined();
      }));

    it("persists the tree state, tiles and bundles of an integration", () =>
      using(setup, async ({ driver }) => {
        const hashes = Uint8Array.from({ length: 64 }, (_, i) => i);
        const bundle = encodeBundle([entry(0), entry(1)]);
        const root = rootHash([entry(0), entry(1)].map(leafHash));
        await driver.writeIntegration({
          fromSize: 0n,
          size: 2n,
          rootHash: root,
          tiles: [{ level: 0, index: 0n, width: 2, hashes }],
          bundles: [{ index: 0n, width: 2, data: bundle }],
        });
        expect(await driver.readTreeState()).toEqual({ size: 2n, rootHash: root });
        expect(await driver.readTile({ level: 0, index: 0n, width: 2 })).toEqual(hashes);
        expect(await driver.readEntryBundle({ index: 0n, width: 2 })).toEqual(bundle);
      }));

    it("keeps a partial tile when a fuller version is written beside it", () =>
      using(setup, async ({ driver }) => {
        const narrow = new Uint8Array(32).fill(1);
        const wider = new Uint8Array(64).fill(2);
        const integrate = (fromSize: bigint, size: bigint, width: number, hashes: Uint8Array) =>
          driver.writeIntegration({
            fromSize,
            size,
            rootHash: rootHash([]),
            tiles: [{ level: 0, index: 0n, width, hashes }],
            bundles: [],
          });
        await integrate(0n, 1n, 1, narrow);
        await integrate(1n, 2n, 2, wider);
        expect(await driver.readTile({ level: 0, index: 0n, width: 1 })).toEqual(narrow);
        expect(await driver.readTile({ level: 0, index: 0n, width: 2 })).toEqual(wider);
      }));

    it("refuses an integration computed from a size the tree has already moved past", () =>
      using(setup, async ({ driver }) => {
        const root = rootHash([entry(0), entry(1)].map(leafHash));
        await driver.writeIntegration({ fromSize: 0n, size: 2n, rootHash: root, tiles: [], bundles: [] });
        await expect(
          driver.writeIntegration({ fromSize: 0n, size: 1n, rootHash: rootHash([leafHash(entry(0))]), tiles: [], bundles: [] }),
        ).rejects.toMatchObject({ name: "TreeStateChangedError", message: "tree state changed while integrating: is another writer running?" });
        expect(await driver.readTreeState()).toEqual({ size: 2n, rootHash: root });
      }));

    it("replaces the checkpoint it was told it is replacing", () =>
      using(setup, async ({ driver }) => {
        const first = new TextEncoder().encode("first\n");
        await driver.writeCheckpoint(first, undefined);
        await driver.writeCheckpoint(new TextEncoder().encode("second\n"), first);
        expect(await driver.readCheckpoint()).toEqual(new TextEncoder().encode("second\n"));
      }));

    it("refuses to replace a checkpoint other than the one it expected", () =>
      using(setup, async ({ driver }) => {
        const first = new TextEncoder().encode("first\n");
        await driver.writeCheckpoint(first, undefined);
        await expect(driver.writeCheckpoint(new TextEncoder().encode("late\n"), new TextEncoder().encode("older\n"))).rejects.toMatchObject({
          name: "CheckpointChangedError",
          message: "the checkpoint changed while publishing: is another writer running?",
        });
        await expect(driver.writeCheckpoint(new TextEncoder().encode("late\n"), undefined)).rejects.toMatchObject({
          name: "CheckpointChangedError",
          message: "the checkpoint changed while publishing: is another writer running?",
        });
        expect(await driver.readCheckpoint()).toEqual(first);
      }));

    it("removes partial tiles and bundles once their tiles are full", () =>
      using(setup, async ({ driver }) => {
        const partial = new Uint8Array(32).fill(1);
        const full = new Uint8Array(256 * 32).fill(2);
        await driver.writeIntegration({
          fromSize: 0n,
          size: 1n,
          rootHash: rootHash([]),
          tiles: [{ level: 0, index: 0n, width: 1, hashes: partial }],
          bundles: [{ index: 0n, width: 1, data: encodeBundle([entry(0)]) }],
        });
        await driver.writeIntegration({
          fromSize: 1n,
          size: 256n,
          rootHash: rootHash([]),
          tiles: [{ level: 0, index: 0n, width: 256, hashes: full }],
          bundles: [{ index: 0n, width: 256, data: encodeBundle(Array.from({ length: 256 }, (_, i) => entry(i))) }],
        });
        await driver.collectGarbage(256n);
        expect(await driver.readTile({ level: 0, index: 0n, width: 1 })).toBeUndefined();
        expect(await driver.readEntryBundle({ index: 0n, width: 1 })).toBeUndefined();
        expect(await driver.readTile({ level: 0, index: 0n, width: 256 })).toEqual(full);
        expect(await driver.readEntryBundle({ index: 0n, width: 256 })).toEqual(
          encodeBundle(Array.from({ length: 256 }, (_, i) => entry(i))),
        );
      }));

    it("keeps the partials of tiles that are not yet full", () =>
      using(setup, async ({ driver }) => {
        const partial = new Uint8Array(32).fill(1);
        await driver.writeIntegration({
          fromSize: 0n,
          size: 1n,
          rootHash: rootHash([]),
          tiles: [{ level: 0, index: 0n, width: 1, hashes: partial }],
          bundles: [],
        });
        await driver.collectGarbage(1n);
        await driver.collectGarbage(1n);
        expect(await driver.readTile({ level: 0, index: 0n, width: 1 })).toEqual(partial);
      }));

    it("continues indices after collecting every sequenced entry", () =>
      using(setup, async ({ driver }) => {
        await driver.sequence([entry(0), entry(1)]);
        await driver.writeIntegration({ fromSize: 0n, size: 2n, rootHash: rootHash([]), tiles: [], bundles: [] });
        await driver.collectGarbage(2n);
        expect(await driver.sequence([entry(2)])).toBe(2n);
      }));

    it("keeps sequenced entries at or above the collected size", () =>
      using(setup, async ({ driver }) => {
        await driver.sequence([entry(0), entry(1)]);
        await driver.sequence([entry(2)]);
        await driver.writeIntegration({ fromSize: 0n, size: 2n, rootHash: rootHash([]), tiles: [], bundles: [] });
        await driver.collectGarbage(2n);
        expect(indexedFrom(await driver.readSequenced(2n), 2n)).toEqual(indexedEntries(2n, [entry(2)]));
      }));

    it("refuses to collect up to a smaller size than before, keeping later entries", () =>
      using(setup, async ({ driver }) => {
        await driver.sequence([entry(0), entry(1), entry(2)]);
        await driver.sequence([entry(3)]);
        await driver.writeIntegration({ fromSize: 0n, size: 3n, rootHash: rootHash([]), tiles: [], bundles: [] });
        await driver.collectGarbage(3n);
        await expect(driver.collectGarbage(1n)).rejects.toThrow();
        expect(indexedFrom(await driver.readSequenced(3n), 3n)).toEqual(indexedEntries(3n, [entry(3)]));
        expect(await driver.sequence([entry(4)])).toBe(4n);
      }));

    it("keeps later sequenced entries across repeated collections", () =>
      using(setup, async ({ driver }) => {
        await driver.sequence([entry(0)]);
        await driver.sequence([entry(1)]);
        await driver.sequence([entry(2), entry(3)]);
        await driver.writeIntegration({ fromSize: 0n, size: 1n, rootHash: rootHash([]), tiles: [], bundles: [] });
        await driver.collectGarbage(1n);
        expect(indexedFrom(await driver.readSequenced(1n), 1n)).toEqual(indexedEntries(1n, [entry(1), entry(2), entry(3)]));
        await driver.writeIntegration({ fromSize: 1n, size: 2n, rootHash: rootHash([]), tiles: [], bundles: [] });
        await driver.collectGarbage(2n);
        expect(indexedFrom(await driver.readSequenced(2n), 2n)).toEqual(indexedEntries(2n, [entry(2), entry(3)]));
      }));

    it(
      "backs an appender whose published log verifies",
      () =>
        using(setup, async ({ driver }) => {
          const appender = createAppender({
            driver,
            signer: testSigner(),
            batching: { writeAtSize: 256, writeAtAge: 0 },
          });
          const added = await Promise.all(
            Array.from({ length: 300 }, async (_, i) => ({
              entry: entry(i),
              index: (await appender.add(entry(i))).index,
            })),
          );
          await appender.shutdown();
          const message = await driver.readCheckpoint();
          if (message === undefined) {
            throw new Error("no checkpoint was published");
          }
          expect(
            await checkLogInvariants({ driver, origin: TEST_ORIGIN, logVerifier: testVerifier(), acknowledged: added, checkpoints: [message] }),
          ).toEqual([]);
          expect((await driver.readTreeState()).size).toBe(300n);
        }),
      END_TO_END_TIMEOUT_MS,
    );
  });
};
