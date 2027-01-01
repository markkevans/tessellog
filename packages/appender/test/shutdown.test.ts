import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createAppender,
  createMemoryAntispamStore,
  createMemoryDriver,
  type Appender,
  type AppenderOptions,
} from "../src/index.js";
import type { AntispamStore } from "../src/driver-contract.js";
import { logSigner } from "./fixtures/keys.js";
import { checkpointIn, countingCheckpointWrites } from "./fixtures/logs.js";

const entry = (i: number): Uint8Array => new TextEncoder().encode(`entry ${i}`);

const appenderWith = (overrides?: Partial<AppenderOptions>): Appender =>
  createAppender({ driver: createMemoryDriver(), signer: logSigner(), ...overrides });

const publishedSize = async (appender: Appender): Promise<bigint | undefined> => {
  const message = await appender.reader.readCheckpoint();
  return message === undefined ? undefined : (await checkpointIn(message)).size;
};

afterEach(() => {
  vi.useRealTimers();
});

describe("shutting down", () => {
  it("sequences entries still waiting in a batch", async () => {
    const appender = appenderWith();
    const pending = [appender.add(entry(0)), appender.add(entry(1))];
    await appender.shutdown();
    expect(await Promise.all(pending)).toEqual([
      { index: 0n, isDup: false },
      { index: 1n, isDup: false },
    ]);
  });

  it("sequences nothing when no entries are waiting", async () => {
    const memory = createMemoryDriver();
    const batches: (readonly Uint8Array[])[] = [];
    const appender = appenderWith({
      driver: {
        ...memory,
        sequence: async (entries) => {
          batches.push(entries);
          return memory.sequence(entries);
        },
      },
      batching: { writeAtSize: 1 },
    });
    await appender.add(entry(0));
    await appender.shutdown();
    expect(batches).toEqual([[entry(0)]]);
  });

  it("publishes a checkpoint covering every added entry", async () => {
    const appender = appenderWith();
    const pending = [0, 1, 2].map((i) => appender.add(entry(i)));
    await appender.shutdown();
    await Promise.all(pending);
    expect(await publishedSize(appender)).toBe(3n);
  });

  it("refuses entries added after shutdown", async () => {
    const appender = appenderWith();
    await appender.shutdown();
    await expect(appender.add(entry(0))).rejects.toThrow("appender has been shut down");
  });

  it("leaves no timers running", async () => {
    vi.useFakeTimers();
    const appender = appenderWith();
    void appender.add(entry(0));
    await appender.shutdown();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops publishing checkpoints", async () => {
    vi.useFakeTimers();
    const { driver, writes } = countingCheckpointWrites();
    const appender = appenderWith({ driver });
    await appender.shutdown();
    const writesAtShutdown = writes();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(writes()).toBe(writesAtShutdown);
  });
});

describe("adds that race a shutdown", () => {
  it("refuses an add still waiting on the antispam store when shutdown begins, and sequences nothing after it", async () => {
    const memory = createMemoryAntispamStore();
    const gate = { open: (): void => undefined, reached: (): void => undefined };
    const opened = new Promise<void>((resolve) => {
      gate.open = resolve;
    });
    const reached = new Promise<void>((resolve) => {
      gate.reached = resolve;
    });
    const slowStore: AntispamStore = {
      ...memory,
      lookup: async (identity) => {
        gate.reached();
        await opened;
        return memory.lookup(identity);
      },
    };
    const driver = createMemoryDriver();
    const appender = createAppender({ driver, signer: logSigner(), batching: { writeAtSize: 1 }, antispam: { store: slowStore } });
    const late = appender.add(entry(0));
    await reached;
    await appender.shutdown();
    gate.open();
    await expect(late).rejects.toEqual(new Error("appender has been shut down"));
    expect(await driver.readSequenced(0n)).toEqual([]);
  });
});
