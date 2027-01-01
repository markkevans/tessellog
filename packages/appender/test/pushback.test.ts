import { describe, expect, it, vi } from "vitest";
import {
  createAppender,
  createMemoryDriver,
  PushbackError,
  type Appender,
  type AppenderOptions,
} from "../src/index.js";
import type { LogDriver } from "../src/driver-contract.js";
import { logSigner } from "./fixtures/keys.js";

const DEFAULT_MAX_OUTSTANDING = 4096;

const entry = (i: number): Uint8Array => new TextEncoder().encode(`entry ${i}`);

const gatedIntegration = (): { driver: LogDriver; release: () => void } => {
  const memory = createMemoryDriver();
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    driver: {
      ...memory,
      writeIntegration: async (update) => {
        await gate;
        await memory.writeIntegration(update);
      },
    },
    release: () => release(),
  };
};

const withGatedAppender = async (
  { overrides, fakeTimers = false }: { readonly overrides: Partial<AppenderOptions>; readonly fakeTimers?: boolean },
  test: (appender: Appender, release: () => void) => Promise<void>,
): Promise<void> => {
  if (fakeTimers) {
    vi.useFakeTimers();
  }
  const { driver, release } = gatedIntegration();
  const appender = createAppender({ driver, signer: logSigner(), ...overrides });
  try {
    await test(appender, release);
  } finally {
    vi.useRealTimers();
    release();
    await appender.shutdown();
  }
};

const refusalOf = (adding: Promise<unknown>): Promise<unknown> =>
  adding.then(
    () => undefined,
    (error: unknown) => error,
  );

describe("pushing back when integration falls behind", () => {
  it("refuses entries beyond the configured outstanding limit", () =>
    withGatedAppender({ overrides: { batching: { writeAtSize: 1 }, pushback: { maxOutstanding: 2 } } }, async (appender) => {
      await appender.add(entry(0));
      await appender.add(entry(1));
      const refused = await refusalOf(appender.add(entry(2)));
      expect(refused).toBeInstanceOf(PushbackError);
      expect(refused).toMatchObject({ name: "PushbackError", message: "too many entries awaiting integration" });
    }));

  it("keeps counting the entries a partial integration left behind", async () => {
    const memory = createMemoryDriver();
    const gates: (() => void)[] = [];
    const driver: LogDriver = {
      ...memory,
      writeIntegration: async (update) => {
        await new Promise<void>((resolve) => gates.push(resolve));
        await memory.writeIntegration(update);
      },
    };
    const appender = createAppender({ driver, signer: logSigner(), batching: { writeAtSize: 1 }, pushback: { maxOutstanding: 2 } });
    try {
      await appender.add(entry(0));
      await vi.waitFor(() => expect(gates).toHaveLength(1));
      await appender.add(entry(1));
      gates[0]?.();
      await vi.waitFor(async () => expect(await appender.reader.integratedSize()).toBe(1n));
      await appender.add(entry(2));
      expect(await refusalOf(appender.add(entry(3)))).toBeInstanceOf(PushbackError);
    } finally {
      const release = setInterval(() => gates.forEach((open) => open()), 1);
      await appender.shutdown();
      clearInterval(release);
    }
  });

  it("accepts entries again once integration catches up", () =>
    withGatedAppender(
      { overrides: { batching: { writeAtSize: 1 }, pushback: { maxOutstanding: 2 } } },
      async (appender, release) => {
        await appender.add(entry(0));
        await appender.add(entry(1));
        release();
        await vi.waitFor(async () => {
          expect(await appender.reader.integratedSize()).toBe(2n);
        });
        expect(await appender.add(entry(2))).toEqual({ index: 2n, isDup: false });
      },
    ));

  it("counts entries still waiting in a batch as outstanding", () =>
    withGatedAppender({ overrides: { pushback: { maxOutstanding: 2 } }, fakeTimers: true }, async (appender) => {
      void appender.add(entry(0));
      void appender.add(entry(1));
      const refused = await refusalOf(appender.add(entry(2)));
      expect(refused).toBeInstanceOf(PushbackError);
      expect(refused).toEqual(new PushbackError());
    }));

  it("allows 4096 outstanding entries by default", () =>
    withGatedAppender({ overrides: {}, fakeTimers: true }, async (appender) => {
      const accepted = Array.from({ length: DEFAULT_MAX_OUTSTANDING }, (_, i) => appender.add(entry(i)));
      await vi.advanceTimersByTimeAsync(250);
      await Promise.all(accepted);
      const refused = await refusalOf(appender.add(entry(DEFAULT_MAX_OUTSTANDING)));
      expect(refused).toBeInstanceOf(PushbackError);
      expect(refused).toEqual(new PushbackError());
    }));
});

describe("pushing back after a restart with a backlog", () => {
  it("counts only the entries this appender accepted, so a previous run's backlog can't open the limit", async () => {
    const inner = createMemoryDriver();
    await inner.sequence(Array.from({ length: 50 }, (_, i) => entry(1000 + i)));
    let integrations = 0;
    let release: () => void = () => undefined;
    const stalled = new Promise<void>((resolve) => {
      release = resolve;
    });
    const driver: LogDriver = {
      ...inner,
      writeIntegration: async (update) => {
        integrations += 1;
        if (integrations > 1) {
          await stalled;
        }
        await inner.writeIntegration(update);
      },
    };
    const appender = createAppender({
      driver,
      signer: logSigner(),
      batching: { writeAtSize: 1, writeAtAge: 0 },
      pushback: { maxOutstanding: 4 },
      checkpointInterval: 60_000,
      garbageCollection: { interval: 0 },
      onError: () => undefined,
    });
    await vi.waitFor(async () => expect((await inner.readTreeState()).size).toBe(50n));
    const outcomes = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => appender.add(entry(i))));
    expect(outcomes.filter(({ status }) => status === "fulfilled")).toHaveLength(4);
    expect(outcomes.filter((outcome) => outcome.status === "rejected" && outcome.reason instanceof PushbackError)).toHaveLength(16);
    release();
    await appender.shutdown();
  });

  it("doesn't count an entry that was integrated before its add returned", async () => {
    const inner = createMemoryDriver();
    const deferred = () => {
      let resolve: () => void = () => undefined;
      const promise = new Promise<void>((settle) => {
        resolve = settle;
      });
      return { promise, resolve };
    };
    const startUp = deferred();
    const stored = deferred();
    const returned = deferred();
    const driver: LogDriver = {
      ...inner,
      readCheckpoint: async () => {
        await startUp.promise;
        return inner.readCheckpoint();
      },
      sequence: async (entries) => {
        const firstIndex = await inner.sequence(entries);
        stored.resolve();
        await returned.promise;
        return firstIndex;
      },
    };
    const appender = createAppender({
      driver,
      signer: logSigner(),
      batching: { writeAtSize: 1, writeAtAge: 0 },
      pushback: { maxOutstanding: 1 },
      checkpointInterval: 60_000,
      garbageCollection: { interval: 0 },
    });
    const first = appender.add(entry(0));
    await stored.promise;
    startUp.resolve();
    await vi.waitFor(() => expect(appender.status().integratedSize).toBe(1n));
    returned.resolve();
    expect((await first).index).toBe(0n);
    expect((await appender.add(entry(1))).index).toBe(1n);
    await appender.shutdown();
  });
});
