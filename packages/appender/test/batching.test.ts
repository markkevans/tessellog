import { afterEach, describe, expect, it, vi } from "vitest";
import { createAppender, createMemoryDriver, type AddResult, type AppenderOptions } from "../src/index.js";
import type { LogDriver } from "../src/driver-contract.js";
import { logSigner } from "./fixtures/keys.js";

const DEFAULT_MAX_AGE_MS = 250;
const DEFAULT_MAX_SIZE = 256;

const entry = (i: number): Uint8Array => new TextEncoder().encode(`entry ${i}`);

const recordingDriver = (): { driver: LogDriver; batchSizes: () => readonly number[] } => {
  const memory = createMemoryDriver();
  let sizes: readonly number[] = [];
  return {
    driver: {
      ...memory,
      sequence: async (entries) => {
        sizes = [...sizes, entries.length];
        return memory.sequence(entries);
      },
    },
    batchSizes: () => sizes,
  };
};

const gatedFirstWrite = (): { driver: LogDriver; batchSizes: () => readonly number[]; release: () => void } => {
  const { driver, batchSizes } = recordingDriver();
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    driver: {
      ...driver,
      sequence: async (entries) => {
        const first = batchSizes().length === 0;
        const index = await driver.sequence(entries);
        await (first ? gate : Promise.resolve());
        return index;
      },
    },
    batchSizes,
    release: () => release(),
  };
};

const appenderWith = (overrides?: Partial<AppenderOptions>) =>
  createAppender({ driver: createMemoryDriver(), signer: logSigner(), ...overrides });

const tracked = (pending: Promise<AddResult>): (() => "pending" | "settled") => {
  let state: "pending" | "settled" = "pending";
  void pending.then(() => {
    state = "settled";
  });
  return () => state;
};

afterEach(() => {
  vi.useRealTimers();
});

describe("batching entries", () => {
  it("holds a partial batch until it reaches the default maximum age", async () => {
    vi.useFakeTimers();
    const pending = appenderWith().add(entry(0));
    const state = tracked(pending);
    await vi.advanceTimersByTimeAsync(DEFAULT_MAX_AGE_MS - 1);
    expect(state()).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ index: 0n, isDup: false });
  });

  it("sequences a full batch without waiting", async () => {
    vi.useFakeTimers();
    const appender = appenderWith({ batching: { writeAtSize: 4 } });
    const results = await Promise.all([0, 1, 2, 3].map((i) => appender.add(entry(i))));
    expect(results.map(({ index }) => index)).toEqual([0n, 1n, 2n, 3n]);
  });

  it("sequences each batch with a single driver call", async () => {
    vi.useFakeTimers();
    const { driver, batchSizes } = recordingDriver();
    const appender = appenderWith({ driver });
    const pending = Array.from({ length: DEFAULT_MAX_SIZE + 10 }, (_, i) => appender.add(entry(i)));
    await vi.advanceTimersByTimeAsync(DEFAULT_MAX_AGE_MS);
    await Promise.all(pending);
    expect(batchSizes()).toEqual([DEFAULT_MAX_SIZE, 10]);
  });

  it("honours a configured maximum age", async () => {
    vi.useFakeTimers();
    const state = tracked(appenderWith({ batching: { writeAtAge: 10 } }).add(entry(0)));
    await vi.advanceTimersByTimeAsync(9);
    expect(state()).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);
    expect(state()).toBe("settled");
  });

  it("rejects every add in a batch the driver fails to sequence", async () => {
    vi.useFakeTimers();
    const failure = new Error("storage unavailable");
    const appender = appenderWith({
      driver: { ...createMemoryDriver(), sequence: async () => Promise.reject(failure) },
      batching: { writeAtSize: 2 },
    });
    const results = await Promise.allSettled([appender.add(entry(0)), appender.add(entry(1))]);
    expect(results).toEqual([
      { status: "rejected", reason: failure },
      { status: "rejected", reason: failure },
    ]);
  });
});

describe("batching more entries while a batch is being written", () => {
  it("puts every entry that arrives during a write into the next batch, even beyond the maximum size", async () => {
    const { driver, batchSizes, release } = gatedFirstWrite();
    const appender = appenderWith({ driver, batching: { writeAtSize: 2, writeAtAge: 0 } });
    const first = [0, 1].map((i) => appender.add(entry(i)));
    await vi.waitFor(() => expect(batchSizes()).toEqual([2]));
    const waiting = [2, 3, 4, 5, 6].map((i) => appender.add(entry(i)));
    release();
    const results = await Promise.all([...first, ...waiting]);
    expect(results.map(({ index }) => index)).toEqual([0n, 1n, 2n, 3n, 4n, 5n, 6n]);
    expect(batchSizes()).toEqual([2, 5]);
    await appender.shutdown();
  });

  it("holds entries left after a write until the oldest reaches the maximum age", async () => {
    vi.useFakeTimers();
    const { driver, batchSizes, release } = gatedFirstWrite();
    const appender = appenderWith({ driver, batching: { writeAtSize: 10, writeAtAge: 100 } });
    const first = appender.add(entry(0));
    await vi.advanceTimersByTimeAsync(120);
    const state = tracked(appender.add(entry(1)));
    await vi.advanceTimersByTimeAsync(30);
    release();
    await first;
    await vi.advanceTimersByTimeAsync(69);
    expect([state(), batchSizes()]).toEqual(["pending", [1]]);
    await vi.advanceTimersByTimeAsync(1);
    expect([state(), batchSizes()]).toEqual(["settled", [1, 1]]);
  });

  it("writes entries that arrived during a write before shutting down", async () => {
    const { driver, batchSizes, release } = gatedFirstWrite();
    const appender = appenderWith({ driver, batching: { writeAtSize: 1, writeAtAge: 60_000 } });
    const first = appender.add(entry(0));
    await vi.waitFor(() => expect(batchSizes()).toEqual([1]));
    const later = appender.add(entry(1));
    const shuttingDown = appender.shutdown();
    release();
    await shuttingDown;
    expect([(await first).index, (await later).index]).toEqual([0n, 1n]);
  });
});
