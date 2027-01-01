import { encodeBundle, entriesPath as tlogEntriesPath, rootHash, type BundleAddress } from "@tessellog/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAppender, createMemoryDriver, type AppenderOptions } from "../src/index.js";
import type { LogDriver } from "../src/driver-contract.js";
import { logSigner } from "./fixtures/keys.js";

const entry = (i: number): Uint8Array => new TextEncoder().encode(`entry ${i}`);

const recordingGarbage = (): { driver: LogDriver; collected: () => readonly bigint[] } => {
  const memory = createMemoryDriver();
  let sizes: readonly bigint[] = [];
  return {
    driver: {
      ...memory,
      collectGarbage: async (upToSize) => {
        sizes = [...sizes, upToSize];
        await memory.collectGarbage(upToSize);
      },
    },
    collected: () => sizes,
  };
};

const appenderWith = (overrides: Partial<AppenderOptions>) =>
  createAppender({ driver: createMemoryDriver(), signer: logSigner(), batching: { writeAtSize: 1 }, ...overrides });

afterEach(() => {
  vi.useRealTimers();
});

describe("collecting garbage in the background", () => {
  it("collects up to the published size on Tessera's default one-minute interval", async () => {
    vi.useFakeTimers();
    const { driver, collected } = recordingGarbage();
    const appender = appenderWith({ driver });
    await Promise.all([0, 1, 2].map((i) => appender.add(entry(i))));
    await vi.waitFor(async () => {
      expect(await appender.reader.integratedSize()).toBe(3n);
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(collected().at(-1)).toBe(3n);
  });

  it("collects nothing before a checkpoint has been published", async () => {
    vi.useFakeTimers();
    const { driver, collected } = recordingGarbage();
    const neverPublishing = {
      ...driver,
      writeCheckpoint: async () => {
        throw new Error("storage unavailable");
      },
    };
    appenderWith({ driver: neverPublishing, onError: () => undefined });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(collected()).toEqual([]);
  });

  it("can be disabled", async () => {
    vi.useFakeTimers();
    const { driver, collected } = recordingGarbage();
    const appender = appenderWith({ driver, garbageCollection: { interval: 0 } });
    await vi.advanceTimersByTimeAsync(600_000);
    await appender.shutdown();
    expect(collected()).toEqual([]);
  });

  it("reports garbage collection failures", async () => {
    vi.useFakeTimers();
    const reported: unknown[] = [];
    appenderWith({
      driver: {
        ...createMemoryDriver(),
        collectGarbage: async () => {
          throw new Error("storage refused the delete");
        },
      },
      garbageCollection: { interval: 1_000 },
      checkpointInterval: 500,
      checkpointRepublishInterval: 500,
      onError: (error) => {
        reported.push(error);
      },
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(String(reported[0])).toContain("storage refused the delete");
  });

  it("rejects a negative interval", () => {
    expect(() => appenderWith({ garbageCollection: { interval: -1 } })).toThrow(
      new Error("invalid appender options: garbageCollection.interval: Too small: expected number to be >=0"),
    );
  });
});

describe("reading sequenced entries from the memory driver after collecting garbage", () => {
  it("refuses a read from below the collected size", async () => {
    const driver = createMemoryDriver();
    await driver.sequence([entry(0), entry(1)]);
    await driver.sequence([entry(2)]);
    await driver.writeIntegration({ fromSize: 0n, size: 2n, rootHash: rootHash([]), tiles: [], bundles: [] });
    await driver.collectGarbage(2n);
    await expect(driver.readSequenced(0n)).rejects.toEqual(new RangeError("cannot read sequenced entries from 0: entries before 2 have been collected"));
  });
});

describe("collecting partial bundles in the memory driver", () => {
  it("deletes them at the driver's own entries path once their bundle is full", async () => {
    const entriesPath = (address: BundleAddress): string => `tile/data/${tlogEntriesPath(address).slice("tile/entries/".length)}`;
    const driver = createMemoryDriver({ entriesPath });
    const bundle = (width: number) => ({ index: 0n, width, data: encodeBundle(Array.from({ length: width }, (_, i) => entry(i))) });
    await driver.writeIntegration({ fromSize: 0n, size: 3n, rootHash: rootHash([]), tiles: [], bundles: [bundle(3)] });
    await driver.writeIntegration({ fromSize: 3n, size: 256n, rootHash: rootHash([]), tiles: [], bundles: [bundle(256)] });
    await driver.collectGarbage(256n);
    expect([await driver.readEntryBundle({ index: 0n, width: 3 }), await driver.readEntryBundle({ index: 0n, width: 256 })]).toEqual([
      undefined,
      bundle(256).data,
    ]);
  });
});
