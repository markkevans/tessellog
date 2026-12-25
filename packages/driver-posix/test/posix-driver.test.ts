import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { encodeBundle } from "@tessellog/core";
import { describeLogDriver } from "@tessellog/driver-conformance";
import { describe, expect, it } from "vitest";
import { openPosixDriver } from "../src/index.js";
import { allFiles, makeTempDir, removeDir } from "./fixtures/temp-dir.js";

describeLogDriver("the POSIX driver", async () => {
  const root = await makeTempDir();
  const driver = await openPosixDriver({ root });
  return {
    driver,
    cleanup: async () => {
      await driver.close();
      await removeDir(root);
    },
  };
});

const withTempLog = async (test: (root: string) => Promise<void>): Promise<void> => {
  const root = await makeTempDir();
  try {
    await test(root);
  } finally {
    await removeDir(root);
  }
};

describe("storing a log in a directory", () => {
  it("writes tiles, entry bundles and the checkpoint at tlog-tiles paths", () =>
    withTempLog(async (root) => {
      const driver = await openPosixDriver({ root });
      const hashes = new Uint8Array(64).fill(7);
      const bundle = encodeBundle([Uint8Array.of(1), Uint8Array.of(2)]);
      const checkpoint = new TextEncoder().encode("example\n2\nroot\n");
      await driver.writeIntegration({
        fromSize: 0n,
        size: 2n,
        rootHash: new Uint8Array(32),
        tiles: [{ level: 0, index: 0n, width: 2, hashes }],
        bundles: [{ index: 0n, width: 2, data: bundle }],
      });
      await driver.writeCheckpoint(checkpoint, undefined);
      await driver.close();
      expect(new Uint8Array(await readFile(join(root, "tile/0/000.p/2")))).toEqual(hashes);
      expect(new Uint8Array(await readFile(join(root, "tile/entries/000.p/2")))).toEqual(bundle);
      expect(new Uint8Array(await readFile(join(root, "checkpoint")))).toEqual(checkpoint);
    }));

  it("leaves no temporary files behind", () =>
    withTempLog(async (root) => {
      const driver = await openPosixDriver({ root });
      await driver.writeCheckpoint(new TextEncoder().encode("one\n"), undefined);
      await driver.writeCheckpoint(new TextEncoder().encode("two\n"), new TextEncoder().encode("one\n"));
      await driver.close();
      expect((await allFiles(root)).filter((file) => file.includes(".tmp"))).toEqual([]);
    }));
});

const plant = async (root: string, path: string, data: Uint8Array): Promise<void> => {
  await mkdir(join(root, path, ".."), { recursive: true });
  await writeFile(join(root, path), data);
};

const oneTileIntegration = (hashes: Uint8Array) => ({
  fromSize: 0n,
  size: 1n,
  rootHash: new Uint8Array(32),
  tiles: [{ level: 0, index: 0n, width: 1, hashes }],
  bundles: [{ index: 0n, width: 1, data: encodeBundle([Uint8Array.of(1)]) }],
});

describe("never rewriting a published tile or bundle", () => {
  it("refuses to replace a stored tile with different content", () =>
    withTempLog(async (root) => {
      await plant(root, "tile/0/000.p/1", new Uint8Array(32).fill(9));
      const driver = await openPosixDriver({ root });
      await expect(driver.writeIntegration(oneTileIntegration(new Uint8Array(32).fill(1)))).rejects.toThrow(
        "refusing to replace tile/0/000.p/1, which already holds different content",
      );
      expect((await driver.readTreeState()).size).toBe(0n);
      expect(await driver.readTile({ level: 0, index: 0n, width: 1 })).toEqual(new Uint8Array(32).fill(9));
      await driver.close();
    }));

  it("refuses to replace a stored entry bundle with different content", () =>
    withTempLog(async (root) => {
      await plant(root, "tile/entries/000.p/1", encodeBundle([Uint8Array.of(7)]));
      const driver = await openPosixDriver({ root });
      await expect(driver.writeIntegration(oneTileIntegration(new Uint8Array(32).fill(1)))).rejects.toThrow(
        "refusing to replace tile/entries/000.p/1, which already holds different content",
      );
      await driver.close();
    }));

  it("accepts a tile that is already stored with the same content, as after a crash part-way through", () =>
    withTempLog(async (root) => {
      await plant(root, "tile/0/000.p/1", new Uint8Array(32).fill(1));
      const driver = await openPosixDriver({ root });
      await driver.writeIntegration(oneTileIntegration(new Uint8Array(32).fill(1)));
      expect((await driver.readTreeState()).size).toBe(1n);
      expect((await allFiles(root)).filter((file) => file.includes(".tmp"))).toEqual([]);
      await driver.close();
    }));
});

describe("surfacing storage failures", () => {
  it("reports read failures other than a missing file", () =>
    withTempLog(async (root) => {
      await mkdir(join(root, "checkpoint"), { recursive: true });
      const driver = await openPosixDriver({ root });
      await expect(driver.readCheckpoint()).rejects.toThrow(/EISDIR/);
      await driver.close();
    }));
});

describe("refusing writes once closed", () => {
  it("refuses every write after close, so nothing is written without the lock", () =>
    withTempLog(async (root) => {
      const driver = await openPosixDriver({ root });
      await driver.close();
      const closed = new Error("the POSIX driver is closed");
      const refusals = await Promise.allSettled([
        driver.sequence([new TextEncoder().encode("late")]),
        driver.writeIntegration(oneTileIntegration(new Uint8Array(32).fill(1))),
        driver.writeCheckpoint(new TextEncoder().encode("late\n"), undefined),
        driver.collectGarbage(0n),
      ]);
      expect(refusals).toEqual(Array.from({ length: 4 }, () => ({ status: "rejected", reason: closed })));
      expect(await allFiles(root)).toEqual([]);
    }));
});
