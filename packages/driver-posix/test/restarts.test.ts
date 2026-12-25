import { createHash } from "node:crypto";
import { access, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createAppender } from "@tessellog/appender";
import {
  consistencyProofFromTiles,
  entriesPath as tlogEntriesPath,
  openCheckpoint,
  rootHash,
  tilePath,
  verifyConsistency,
  type BundleAddress,
  type Checkpoint,
  type TileAddress,
} from "@tessellog/core";
import { describe, expect, it, vi } from "vitest";
import { openPosixDriver, type PosixDriver } from "../src/index.js";
import { LOG_KEY_NAME, logSigner, logVerifier } from "./fixtures/keys.js";
import { makeTempDir, removeDir } from "./fixtures/temp-dir.js";

const entry = (i: number): Uint8Array => new TextEncoder().encode(`entry ${i}`);

const withTempLog = async (test: (root: string) => Promise<void>): Promise<void> => {
  const root = await makeTempDir();
  try {
    await test(root);
  } finally {
    await removeDir(root);
  }
};

const session = async <T>(root: string, work: (driver: PosixDriver) => Promise<T>): Promise<T> => {
  const driver = await openPosixDriver({ root });
  try {
    return await work(driver);
  } finally {
    await driver.close();
  }
};

const publishedCheckpoint = async (driver: PosixDriver): Promise<Checkpoint> => {
  const message = await driver.readCheckpoint();
  const opened =
    message && (await openCheckpoint({ message, origin: LOG_KEY_NAME, logVerifier: logVerifier() }));
  if (!opened?.ok) {
    throw new Error("checkpoint did not open");
  }
  return opened.value.checkpoint;
};

const appendAll = async (driver: PosixDriver, entries: readonly Uint8Array[]) => {
  const appender = createAppender({ driver, signer: logSigner(), batching: { maxSize: 1 } });
  const indices = await entries.reduce<Promise<readonly bigint[]>>(
    async (previous, next) => [...(await previous), (await appender.add(next)).index],
    Promise.resolve([]),
  );
  await appender.shutdown();
  return indices;
};

describe("reopening a POSIX log directory", () => {
  it("continues sequencing from the last index", () =>
    withTempLog(async (root) => {
      await session(root, (driver) => driver.sequence([entry(0), entry(1), entry(2)]));
      expect(await session(root, (driver) => driver.sequence([entry(3)]))).toBe(3n);
    }));

  it("keeps entries that were sequenced but not yet integrated", () =>
    withTempLog(async (root) => {
      await session(root, async (driver) => {
        await driver.sequence([entry(0), entry(1)]);
        await driver.sequence([entry(2)]);
      });
      expect(await session(root, (driver) => driver.readSequenced(1n))).toEqual([
        { firstIndex: 0n, entries: [entry(0), entry(1)] },
        { firstIndex: 2n, entries: [entry(2)] },
      ]);
    }));

  it("refuses to integrate past a lost batch, rather than moving later entries to other indices", () =>
    withTempLog(async (root) => {
      const told = await session(root, async (driver) => {
        await driver.sequence([entry(0), entry(1)]);
        await driver.sequence([entry(2), entry(3)]);
        return driver.sequence([entry(4)]);
      });
      const batches = (await readdir(join(root, ".state/sequenced"))).sort();
      await rm(join(root, ".state/sequenced", batches[1] ?? ""));
      const errors = await session(root, async (driver) => {
        const seen: string[] = [];
        const appender = createAppender({
          driver,
          signer: logSigner(),
          checkpointInterval: 10,
          onError: (error) => seen.push(error instanceof Error ? error.message : String(error)),
        });
        await vi.waitFor(() => expect(seen.length).toBeGreaterThan(0));
        await appender.shutdown();
        expect((await driver.readTreeState()).size).toBe(0n);
        return seen;
      });
      expect(told).toBe(4n);
      expect(errors[0]).toBe("sequenced entries are missing from index 2: the next stored entry is at index 4");
    }));

  it("refuses to extend a tree whose stored tiles were altered, rather than signing over them", () =>
    withTempLog(async (root) => {
      const addAll = (driver: PosixDriver, from: number, to: number, onError: (error: unknown) => void = () => undefined) => {
        const appender = createAppender({ driver, signer: logSigner(), checkpointInterval: 10, batching: { maxSize: 64, maxAge: 1 }, onError });
        return { appender, added: Promise.all(Array.from({ length: to - from }, (_, i) => appender.add(entry(from + i)))) };
      };
      await session(root, async (driver) => {
        const { appender, added } = addAll(driver, 0, 300);
        await appender.awaitPublication((await added).at(-1)?.index ?? 0n);
        await appender.shutdown();
      });
      const tile = join(root, "tile/0/001.p/44");
      const stored = new Uint8Array(await readFile(tile));
      await writeFile(tile, Uint8Array.from(stored, (byte, i) => (i === 0 ? byte ^ 0xff : byte)));
      const errors = await session(root, async (driver) => {
        const seen: string[] = [];
        const { appender, added } = addAll(driver, 300, 400, (error) => seen.push(error instanceof Error ? error.message : String(error)));
        await added;
        await vi.waitFor(() => expect(seen.length).toBeGreaterThan(0));
        await appender.shutdown();
        expect((await driver.readTreeState()).size).toBe(300n);
        expect((await publishedCheckpoint(driver)).size).toBe(300n);
        return seen;
      });
      expect(errors[0]).toBe("the stored tiles don't reproduce the tree's recorded root at size 300: has storage been altered?");
    }));

  it("keeps the integrated tree state", () =>
    withTempLog(async (root) => {
      const root2 = rootHash([entry(0), entry(1)]);
      await session(root, (driver) =>
        driver.writeIntegration({ fromSize: 0n, size: 2n, rootHash: root2, tiles: [], bundles: [] }),
      );
      expect(await session(root, (driver) => driver.readTreeState())).toEqual({
        size: 2n,
        rootHash: root2,
      });
    }));

  it("grows one consistent log across appender sessions", () =>
    withTempLog(async (root) => {
      const firstIndices = await session(root, (driver) =>
        appendAll(driver, Array.from({ length: 10 }, (_, i) => entry(i))),
      );
      const first = await session(root, publishedCheckpoint);
      const secondIndices = await session(root, (driver) =>
        appendAll(driver, Array.from({ length: 5 }, (_, i) => entry(10 + i))),
      );
      const second = await session(root, publishedCheckpoint);
      const proof = await session(root, (driver) =>
        consistencyProofFromTiles({
          oldSize: first.size,
          newSize: second.size,
          readTile: async (address: TileAddress) => {
            const tile = await driver.readTile(address);
            if (tile === undefined) {
              throw new Error(`missing tile ${tilePath(address)}`);
            }
            return tile;
          },
        }),
      );
      expect([...firstIndices, ...secondIndices]).toEqual(
        Array.from({ length: 15 }, (_, i) => BigInt(i)),
      );
      expect(second.size).toBe(15n);
      expect(
        verifyConsistency({
          oldSize: first.size,
          newSize: second.size,
          oldRoot: first.rootHash,
          newRoot: second.rootHash,
          proof,
        }).ok,
      ).toBe(true);
    }));
});

describe("tidying sequenced batches", () => {
  const sequencedFiles = async (root: string): Promise<readonly string[]> => readdir(join(root, ".state", "sequenced"));

  it("deletes the files of batches that are fully integrated, keeping the newest", () =>
    withTempLog(async (root) => {
      await session(root, async (driver) => {
        await driver.sequence([entry(0)]);
        await driver.sequence([entry(1)]);
        await driver.sequence([entry(2)]);
        await driver.writeIntegration({ fromSize: 0n, size: 2n, rootHash: rootHash([]), tiles: [], bundles: [] });
        await driver.collectGarbage(2n);
      });
      expect(await sequencedFiles(root)).toHaveLength(1);
      await session(root, async (driver) => {
        expect(await driver.sequence([entry(3)])).toBe(3n);
      });
    }));

  it("deletes partial bundles kept at a custom entries path once their bundle is full", () =>
    withTempLog(async (root) => {
      const entriesPath = (address: BundleAddress): string => `tile/data/${tlogEntriesPath(address).slice("tile/entries/".length)}`;
      const driver = await openPosixDriver({ root, entriesPath });
      try {
        await driver.writeIntegration({ fromSize: 0n, size: 3n, rootHash: rootHash([]), tiles: [], bundles: [{ index: 0n, width: 3, data: entry(0) }] });
        await driver.writeIntegration({ fromSize: 3n, size: 256n, rootHash: rootHash([]), tiles: [], bundles: [{ index: 0n, width: 256, data: entry(1) }] });
        await driver.collectGarbage(256n);
      } finally {
        await driver.close();
      }
      const exists = (path: string) => access(join(root, path)).then(() => true, () => false);
      expect([await exists("tile/data/000.p"), await exists("tile/data/000")]).toEqual([false, true]);
    }));

  it("ignores a temporary file left by a crash part-way through writing a batch", () =>
    withTempLog(async (root) => {
      await session(root, (driver) => driver.sequence([entry(0)]));
      await writeFile(join(root, ".state", "sequenced", "00000000000000000001.tmp-crashed"), "partial");
      await session(root, async (driver) => {
        expect(await driver.sequence([entry(1)])).toBe(1n);
      });
    }));
});

describe("refusing corrupt state", () => {
  const stateFile = async (root: string, name: string): Promise<string> => {
    await session(root, (driver) => driver.sequence([entry(0)]));
    const stateDir = join(root, ".state");
    const files = await readdir(stateDir, { recursive: true });
    const match = files.find((file) => file.startsWith(`${name}/`));
    if (match === undefined) {
      throw new Error(`no ${name} state file in ${files.join(", ")}`);
    }
    return join(stateDir, match);
  };

  it.each([
    ["an entry longer than the file", Uint8Array.of(0, 0, 0, 9, 1)],
    ["a truncated length prefix", Uint8Array.of(0, 0)],
  ])("refuses to open with a sequenced batch holding %s", (_, contents) =>
    withTempLog(async (root) => {
      const batch = await stateFile(root, "sequenced");
      await writeFile(batch, contents);
      await expect(openPosixDriver({ root })).rejects.toThrow(/corrupt sequenced batch/);
    }));

  it("reads a sequenced batch of very many entries without running out of stack", () =>
    withTempLog(async (root) => {
      const batch = await stateFile(root, "sequenced");
      const payload = new Uint8Array(4 * 200_000);
      const count = Buffer.alloc(4);
      count.writeUInt32BE(200_000);
      await writeFile(batch, Buffer.concat([Buffer.from("TLB1"), count, createHash("sha256").update(payload).digest(), payload]));
      const batches = await session(root, (driver) => driver.readSequenced(0n));
      expect(batches.reduce((count, { entries }) => count + entries.length, 0)).toBe(200_000);
    }));

  it("refuses to open when the tree state belongs to something else", () =>
    withTempLog(async (root) => {
      await mkdir(join(root, ".state"), { recursive: true });
      await writeFile(
        join(root, ".state", "tree"),
        "example.com/log\n0\n47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=\n",
      );
      await expect(openPosixDriver({ root })).rejects.toThrow(/corrupt tree state: unexpected origin/);
    }));

  it("refuses to open when the sequenced directory is not a directory", () =>
    withTempLog(async (root) => {
      await mkdir(join(root, ".state"), { recursive: true });
      await writeFile(join(root, ".state", "sequenced"), "not a directory");
      await expect(openPosixDriver({ root })).rejects.toThrow(/ENOTDIR/);
    }));
});
