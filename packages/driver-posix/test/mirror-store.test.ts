import { createHash } from "node:crypto";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describeMirrorStore } from "@tessellog/driver-conformance";
import { describe, expect, it } from "vitest";
import { openPosixMirrorStore } from "../src/index.js";
import { makeTempDir, removeDir } from "./fixtures/temp-dir.js";

const ORIGIN = "example.com/log";

describeMirrorStore("the POSIX mirror store", async () => {
  const root = await makeTempDir();
  const store = await openPosixMirrorStore({ root });
  return {
    store,
    cleanup: async () => {
      await store.close();
      await removeDir(root);
    },
  };
});

const withTempDir = async (test: (root: string) => Promise<void>): Promise<void> => {
  const root = await makeTempDir();
  try {
    await test(root);
  } finally {
    await removeDir(root);
  }
};

const originDirectory = (root: string, origin: string): string => join(root, createHash("sha256").update(origin).digest("hex"));

describe("persisting the mirror store", () => {
  it("remembers checkpoints, tiles and bundles after reopening", () =>
    withTempDir(async (root) => {
      const first = await openPosixMirrorStore({ root });
      await first.replacePending(ORIGIN, Uint8Array.of(1), undefined);
      await first.replaceCheckpoint(ORIGIN, Uint8Array.of(2), undefined);
      await first.writeTile(ORIGIN, { level: 1, index: 3n, width: 4 }, Uint8Array.of(3));
      await first.writeEntryBundle(ORIGIN, { index: 3n, width: 4 }, Uint8Array.of(4));
      await first.close();
      const reopened = await openPosixMirrorStore({ root });
      expect(await reopened.replacePending(ORIGIN, Uint8Array.of(5), undefined)).toBe(false);
      expect([
        await reopened.readPending(ORIGIN),
        await reopened.readCheckpoint(ORIGIN),
        await reopened.readTile(ORIGIN, { level: 1, index: 3n, width: 4 }),
        await reopened.readEntryBundle(ORIGIN, { index: 3n, width: 4 }),
      ]).toEqual([Uint8Array.of(1), Uint8Array.of(2), Uint8Array.of(3), Uint8Array.of(4)]);
      await reopened.close();
    }));

  it("lays each log out under the hex SHA-256 of its origin, as the mirror serves it", () =>
    withTempDir(async (root) => {
      const store = await openPosixMirrorStore({ root });
      await store.replaceCheckpoint(ORIGIN, Uint8Array.of(2), undefined);
      await store.writeTile(ORIGIN, { level: 0, index: 1234n, width: 5 }, Uint8Array.of(3));
      await store.writeEntryBundle(ORIGIN, { index: 1234n, width: 256 }, Uint8Array.of(4));
      const directory = originDirectory(root, ORIGIN);
      expect([
        await readFile(join(directory, "checkpoint")),
        await readFile(join(directory, "tile/0/x001/234.p/5")),
        await readFile(join(directory, "tile/entries/x001/234")),
      ]).toEqual([Buffer.of(2), Buffer.of(3), Buffer.of(4)]);
      await store.close();
    }));

  it("keeps replacing other checkpoints after one replacement fails", () =>
    withTempDir(async (root) => {
      const store = await openPosixMirrorStore({ root });
      await mkdir(join(originDirectory(root, ORIGIN), "pending"), { recursive: true });
      await expect(store.replacePending(ORIGIN, Uint8Array.of(1), undefined)).rejects.toMatchObject({ code: "EISDIR" });
      expect(await store.replacePending("example.com/other", Uint8Array.of(2), undefined)).toBe(true);
      await store.close();
    }));

  it("refuses a second store on the same directory while the first is open", () =>
    withTempDir(async (root) => {
      const first = await openPosixMirrorStore({ root });
      await expect(openPosixMirrorStore({ root })).rejects.toThrow(/cannot lock mirror directory/);
      await first.close();
      const second = await openPosixMirrorStore({ root });
      await second.close();
    }));
});

describe("refusing writes once closed", () => {
  it("refuses every write after close, so nothing is written without the lock", () =>
    withTempDir(async (root) => {
      const store = await openPosixMirrorStore({ root });
      await store.close();
      const refusals = await Promise.allSettled([
        store.replacePending(ORIGIN, Uint8Array.of(1), undefined),
        store.replaceCheckpoint(ORIGIN, Uint8Array.of(2), undefined),
        store.writeTile(ORIGIN, { level: 0, index: 0n, width: 1 }, new Uint8Array(32)),
        store.writeEntryBundle(ORIGIN, { index: 0n, width: 1 }, Uint8Array.of(0, 1, 7)),
      ]);
      expect(refusals).toEqual(
        Array.from({ length: 4 }, () => ({ status: "rejected", reason: new Error("the POSIX mirror store is closed") })),
      );
      expect(await readdir(root)).toEqual([".state"]);
    }));
});
