import { describe, expect, it, vi } from "vitest";
import { createAppender, createMemoryDriver, type Appender, type AppenderOptions } from "../src/index.js";
import { logSigner } from "./fixtures/keys.js";

const entry = (text: string): Uint8Array => new TextEncoder().encode(text);

const START = Date.UTC(2026, 11, 24, 9, 0, 0);

const withAppender = async (overrides: Partial<AppenderOptions>, test: (appender: Appender) => Promise<void>): Promise<void> => {
  const appender = createAppender({ driver: createMemoryDriver(), signer: logSigner(), batching: { writeAtSize: 1 }, ...overrides });
  try {
    await test(appender);
  } finally {
    await appender.shutdown();
  }
};

const atFakeTime = async (test: () => Promise<void>): Promise<void> => {
  vi.useFakeTimers({ now: START });
  try {
    await test();
  } finally {
    vi.useRealTimers();
  }
};

describe("reporting the appender's status", () => {
  it("reports nothing integrated or published before the appender has started", () =>
    withAppender({}, async (appender) => {
      expect(appender.status()).toEqual({
        integratedSize: undefined,
        publishedSize: undefined,
        unpublishedEntries: 0n,
        lastPublishedAt: undefined,
        lastFailure: undefined,
        healthy: true,
      });
    }));

  it("reports entries integrated but not yet published", () =>
    withAppender({ checkpointInterval: 60_000 }, async (appender) => {
      await Promise.all(["a", "b", "c"].map((text) => appender.add(entry(text))));
      await vi.waitFor(() => expect(appender.status().integratedSize).toBe(3n));
      expect(appender.status()).toEqual({
        integratedSize: 3n,
        publishedSize: 0n,
        unpublishedEntries: 3n,
        lastPublishedAt: expect.any(Number),
        lastFailure: undefined,
        healthy: true,
      });
    }));

  it("reports the published size, when it was published, and how far integration has run ahead of it", () =>
    atFakeTime(() =>
      withAppender({ checkpointInterval: 1_000 }, async (appender) => {
        await Promise.all(["a", "b"].map((text) => appender.add(entry(text))));
        await vi.advanceTimersByTimeAsync(1_000);
        await appender.awaitPublication(1n);
        await appender.add(entry("c"));
        await vi.waitFor(() => expect(appender.status().integratedSize).toBe(3n));
        expect(appender.status()).toEqual({
          integratedSize: 3n,
          publishedSize: 2n,
          unpublishedEntries: 1n,
          lastPublishedAt: START + 1_000,
          lastFailure: undefined,
          healthy: true,
        });
      }),
    ));

  it.each<[string, unknown, string]>([
    ["an Error", new Error("storage unavailable"), "storage unavailable"],
    ["something other than an Error", "storage unavailable", "storage unavailable"],
  ])("reports the last background failure, thrown as %s, and when it happened", (_, thrown, message) =>
    atFakeTime(async () => {
      const reported: unknown[] = [];
      const driver = createMemoryDriver();
      await withAppender(
        {
          driver: {
            ...driver,
            writeCheckpoint: async () => {
              throw thrown;
            },
          },
          checkpointInterval: 1_000,
          onError: (error) => reported.push(error),
        },
        async (appender) => {
          await appender.add(entry("a"));
          await vi.advanceTimersByTimeAsync(1_000);
          expect(appender.status().lastFailure).toEqual({ message, at: START + 1_000 });
          expect(reported.at(-1)).toBe(thrown);
        },
      );
    }),
  );
});

type Storage = { failure: string | undefined };

const withFailingCheckpoints = (
  storage: Storage,
  test: (appender: Appender, reported: readonly string[]) => Promise<void>,
): Promise<void> =>
  atFakeTime(async () => {
    const reported: string[] = [];
    const driver = createMemoryDriver();
    await withAppender(
      {
        driver: {
          ...driver,
          writeCheckpoint: async (checkpoint, replaces) => {
            if (storage.failure !== undefined) {
              throw new Error(storage.failure);
            }
            await driver.writeCheckpoint(checkpoint, replaces);
          },
        },
        checkpointInterval: 1_000,
        onError: (error) => reported.push(error instanceof Error ? error.message : String(error)),
      },
      (appender) => test(appender, reported),
    );
  });

describe("reporting a background failure that keeps happening", () => {
  it("reports it once, then again only after errorRepeatInterval", () =>
    withFailingCheckpoints({ failure: "storage unavailable" }, async (appender, reported) => {
      await appender.add(entry("a"));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(reported).toEqual(["storage unavailable"]);
      await vi.advanceTimersByTimeAsync(300_000);
      expect(reported).toEqual(["storage unavailable", "storage unavailable"]);
    }));

  it("reports it straight away when the message changes", () => {
    const storage: Storage = { failure: "storage unavailable" };
    return withFailingCheckpoints(storage, async (appender, reported) => {
      await appender.add(entry("a"));
      await vi.advanceTimersByTimeAsync(1_000);
      storage.failure = "storage full";
      await vi.advanceTimersByTimeAsync(1_000);
      expect(reported).toEqual(["storage unavailable", "storage full"]);
    });
  });

  it("reports it again when it comes back after the log has published", () => {
    const storage: Storage = { failure: "storage unavailable" };
    return withFailingCheckpoints(storage, async (appender, reported) => {
      await appender.add(entry("a"));
      await vi.advanceTimersByTimeAsync(1_000);
      storage.failure = undefined;
      await vi.advanceTimersByTimeAsync(1_000);
      storage.failure = "storage unavailable";
      await appender.add(entry("b"));
      await vi.advanceTimersByTimeAsync(1_000);
      expect(reported).toEqual(["storage unavailable", "storage unavailable"]);
    });
  });
});

describe("reporting whether the appender is healthy", () => {
  it("is unhealthy while background work fails, and healthy again once the log publishes", () => {
    const storage: Storage = { failure: "storage unavailable" };
    return withFailingCheckpoints(storage, async (appender) => {
      await appender.add(entry("a"));
      await vi.advanceTimersByTimeAsync(1_000);
      expect(appender.status().healthy).toBe(false);
      storage.failure = undefined;
      await vi.advanceTimersByTimeAsync(1_000);
      expect(appender.status().healthy).toBe(true);
    });
  });
});

describe("reporting unpublished entries when integration has never run", () => {
  it("counts none, rather than a negative number, when a published log can't integrate", async () => {
    const driver = createMemoryDriver();
    await withAppender({ driver, checkpointInterval: 10 }, async (appender) => {
      const added = await Promise.all(["a", "b", "c"].map((text) => appender.add(entry(text))));
      await appender.awaitPublication(added.at(-1)?.index ?? 0n);
    });
    const broken = { ...driver, readSequenced: async () => [{ firstIndex: 5n, entries: [entry("f")] }] };
    await withAppender({ driver: broken, checkpointInterval: 10, onError: () => undefined }, async (appender) => {
      await vi.waitFor(() => expect([appender.status().publishedSize, appender.status().lastFailure]).toEqual([3n, expect.anything()]));
      expect(appender.status()).toMatchObject({ integratedSize: undefined, unpublishedEntries: 0n });
    });
  });
});
