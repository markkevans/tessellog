import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createAppender, type LogDriver } from "@tessellog/appender";
import { describe, expect, it } from "vitest";
import { openPosixDriver } from "../src/index.js";
import { logSigner } from "./fixtures/keys.js";
import { makeTempDir, removeDir } from "./fixtures/temp-dir.js";

const text = (value: string): Uint8Array => new TextEncoder().encode(value);

const withTempLog = async (test: (root: string) => Promise<void>): Promise<void> => {
  const root = await makeTempDir();
  try {
    await test(root);
  } finally {
    await removeDir(root);
  }
};

const appenderOn = (driver: LogDriver) =>
  createAppender({ driver, signer: logSigner(), batching: { maxSize: 1 }, checkpointInterval: 20, garbageCollection: { interval: 0 }, onError: () => undefined });

const logThree = async (root: string): Promise<void> => {
  const driver = await openPosixDriver({ root });
  const appender = appenderOn(driver);
  await Promise.all(["a", "b", "c"].map((value) => appender.add(text(value))));
  await appender.awaitPublication(2n, { signal: AbortSignal.timeout(2_000) });
  await appender.shutdown();
  await driver.close();
};

const sequencedOnly = async (root: string, values: readonly string[]): Promise<void> => {
  const driver = await openPosixDriver({ root });
  await values.reduce<Promise<unknown>>(async (previous, value) => {
    await previous;
    return driver.sequence([text(value)]);
  }, Promise.resolve());
  await driver.close();
};

const batchFiles = async (root: string): Promise<readonly string[]> => [...(await readdir(join(root, ".state/sequenced")))].sort();

const nextIndexAfterReopening = async (root: string): Promise<bigint> => {
  const driver = await openPosixDriver({ root });
  try {
    return await driver.sequence([text("next")]);
  } finally {
    await driver.close();
  }
};

describe("never handing out an index twice", () => {
  it("continues after the tree, even when every sequenced batch file has gone", () =>
    withTempLog(async (root) => {
      await logThree(root);
      await rm(join(root, ".state/sequenced"), { recursive: true });
      expect(await nextIndexAfterReopening(root)).toBe(3n);
    }));

  it("continues after a batch that was sequenced but not integrated, even when its file has gone", () =>
    withTempLog(async (root) => {
      await sequencedOnly(root, ["a", "b"]);
      const files = await batchFiles(root);
      await rm(join(root, ".state/sequenced", files.at(-1) ?? ""));
      expect(await nextIndexAfterReopening(root)).toBe(2n);
    }));
});

describe("keeping the next-index mark behind the batches", () => {
  it("doesn't move the mark past a batch that couldn't be written", () =>
    withTempLog(async (root) => {
      await sequencedOnly(root, ["a"]);
      const driver = await openPosixDriver({ root });
      const blocker = join(root, ".state/sequenced/00000000000000000001");
      await mkdir(join(blocker, "in-the-way"), { recursive: true });
      await expect(driver.sequence([text("b")])).rejects.toMatchObject({ code: "EISDIR" });
      await driver.close();
      await rm(blocker, { recursive: true });
      expect(await nextIndexAfterReopening(root)).toBe(1n);
    }));
});

describe("refusing a damaged next-index mark", () => {
  it.each(["", "-1\n", "12x\n", "007\n"])("refuses %j in .state/next", (stored) =>
    withTempLog(async (root) => {
      await sequencedOnly(root, ["a"]);
      await writeFile(join(root, ".state/next"), stored);
      await expect(openPosixDriver({ root })).rejects.toThrow("corrupt .state/next");
    }),
  );
});

describe("a damaged garbage collection mark", () => {
  const collectingAfter = async (root: string, stored: string): Promise<{ readonly error: unknown; readonly batches: number }> => {
    await logThree(root);
    await writeFile(join(root, ".state/gc"), stored);
    const driver = await openPosixDriver({ root });
    try {
      const error = await driver.collectGarbage(3n).then(() => undefined, (rejected: unknown) => rejected);
      return { error, batches: (await batchFiles(root)).length };
    } finally {
      await driver.close();
    }
  };

  it.each(["", "-1\n", "12x\n", "007\n", "0x10\n", "3", "3\n\n"])("still forgets integrated batches, then reports %j in .state/gc", (stored) =>
    withTempLog(async (root) => {
      expect(await collectingAfter(root, stored)).toEqual({
        error: new Error("corrupt .state/gc: restore it, or delete it to collect partial tiles from the start"),
        batches: 1,
      });
    }),
  );

  it("reports a mark beyond the size being collected, which would leave partial tiles uncollected", () =>
    withTempLog(async (root) => {
      expect(await collectingAfter(root, "4\n")).toEqual({
        error: new Error(".state/gc says 4 entries were collected, more than the 3 being collected now: restore it, or delete it to collect partial tiles from the start"),
        batches: 1,
      });
    }));

  it("collects from the start when the mark has been deleted", () =>
    withTempLog(async (root) => {
      await logThree(root);
      await rm(join(root, ".state/gc"), { force: true });
      const driver = await openPosixDriver({ root });
      await driver.collectGarbage(3n);
      await driver.close();
      expect(await readFile(join(root, ".state/gc"), "utf8")).toBe("3\n");
    }));
});

describe("refusing sequenced batches that changed after they were sequenced", () => {
  it("refuses a batch file that has been emptied", () =>
    withTempLog(async (root) => {
      await sequencedOnly(root, ["a"]);
      const [name = ""] = await batchFiles(root);
      await writeFile(join(root, ".state/sequenced", name), new Uint8Array());
      await expect(openPosixDriver({ root })).rejects.toThrow(`corrupt sequenced batch ${name}`);
    }));

  it("refuses a batch cut short inside its header", () =>
    withTempLog(async (root) => {
      await sequencedOnly(root, ["a"]);
      const [name = ""] = await batchFiles(root);
      const stored = new Uint8Array(await readFile(join(root, ".state/sequenced", name)));
      await writeFile(join(root, ".state/sequenced", name), stored.slice(0, 10));
      await expect(openPosixDriver({ root })).rejects.toThrow(`corrupt sequenced batch ${name}`);
    }));

  it("refuses a batch whose entries no longer match what was sequenced", () =>
    withTempLog(async (root) => {
      await sequencedOnly(root, ["mine"]);
      const [name = ""] = await batchFiles(root);
      const stored = new Uint8Array(await readFile(join(root, ".state/sequenced", name)));
      await writeFile(join(root, ".state/sequenced", name), Uint8Array.from(stored, (byte, i) => (i === stored.length - 1 ? byte ^ 0xff : byte)));
      await expect(openPosixDriver({ root })).rejects.toThrow(
        `corrupt sequenced batch ${name}: its entries don't match what was sequenced`,
      );
    }));

  it("refuses a batch holding more entries than were sequenced", () =>
    withTempLog(async (root) => {
      await sequencedOnly(root, ["mine"]);
      const [name = ""] = await batchFiles(root);
      const stored = new Uint8Array(await readFile(join(root, ".state/sequenced", name)));
      await writeFile(join(root, ".state/sequenced", name), Uint8Array.of(...stored, 0, 0, 0, 4, ...text("EVIL")));
      await expect(openPosixDriver({ root })).rejects.toThrow(
        `corrupt sequenced batch ${name}: its entries don't match what was sequenced`,
      );
    }));

  const headed = (count: number, payload: Uint8Array): Buffer => {
    const counted = Buffer.alloc(4);
    counted.writeUInt32BE(count);
    return Buffer.concat([Buffer.from("TLB1"), counted, createHash("sha256").update(payload).digest(), payload]);
  };

  it.each([
    ["holds no entries", 0, new Uint8Array()],
    ["frames its entries wrongly", 1, Uint8Array.of(0, 0, 0, 9, 1)],
  ])("refuses a batch that %s, even when its header matches", (_, count, payload) =>
    withTempLog(async (root) => {
      await sequencedOnly(root, ["a"]);
      const [name = ""] = await batchFiles(root);
      await writeFile(join(root, ".state/sequenced", name), headed(count, payload));
      await expect(openPosixDriver({ root })).rejects.toEqual(new Error(`corrupt sequenced batch ${name}`));
    }),
  );

  it("refuses a batch without the header that records its count and hash", () =>
    withTempLog(async (root) => {
      await sequencedOnly(root, ["a"]);
      const [name = ""] = await batchFiles(root);
      await writeFile(join(root, ".state/sequenced", name), Uint8Array.of(0, 0, 0, 1, ...text("a")));
      await expect(openPosixDriver({ root })).rejects.toEqual(new Error(`corrupt sequenced batch ${name}`));
    }));
});

describe("files that don't belong in the sequenced folder", () => {
  it("ignores hidden files such as macOS Finder's .DS_Store", () =>
    withTempLog(async (root) => {
      await logThree(root);
      await writeFile(join(root, ".state/sequenced/.DS_Store"), Uint8Array.of(0, 0, 0, 1, 66));
      const driver = await openPosixDriver({ root });
      await driver.close();
    }));

  it("refuses any other file it doesn't recognise", () =>
    withTempLog(async (root) => {
      await logThree(root);
      await writeFile(join(root, ".state/sequenced/0x10"), Uint8Array.of(0, 0, 0, 1, 66));
      await expect(openPosixDriver({ root })).rejects.toThrow("unexpected file 0x10 in .state/sequenced");
    }));
});
