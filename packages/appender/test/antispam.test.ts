import { sha256 } from "@noble/hashes/sha2.js";
import { toHex } from "@tessellog/core";
import { describe, expect, it, vi } from "vitest";
import {
  createAppender,
  createMemoryDriver,
  createMemoryAntispamStore,
  PushbackAntispamError,
  PushbackError,
  type Appender,
  type AppenderOptions,
} from "../src/index.js";
import type { AntispamStore, LogDriver } from "../src/driver-contract.js";
import { logSigner } from "./fixtures/keys.js";

const entry = (text: string): Uint8Array => new TextEncoder().encode(text);

const countingSequencer = (): { driver: LogDriver; sequenced: () => number } => {
  const memory = createMemoryDriver();
  let count = 0;
  return {
    driver: {
      ...memory,
      sequence: async (entries) => {
        const firstIndex = await memory.sequence(entries);
        count += entries.length;
        return firstIndex;
      },
    },
    sequenced: () => count,
  };
};

const appenderWith = (overrides?: Partial<AppenderOptions>) =>
  createAppender({
    driver: createMemoryDriver(),
    signer: logSigner(),
    batching: { writeAtSize: 1 },
    antispam: { inMemoryEntries: 10 },
    ...overrides,
  });

const withAppender = async (
  { overrides = {}, beforeShutdown = () => undefined }: {
    readonly overrides?: Partial<AppenderOptions>;
    readonly beforeShutdown?: () => void;
  },
  test: (appender: Appender) => Promise<void>,
): Promise<void> => {
  const appender = appenderWith(overrides);
  try {
    await test(appender);
  } finally {
    beforeShutdown();
    await appender.shutdown();
  }
};

describe("deduplicating recently added entries", () => {
  it("remembers many recent entries by default", () =>
    withAppender({ overrides: { antispam: {} } }, async (appender) => {
      const added = await Promise.all(Array.from({ length: 50 }, (_, i) => appender.add(entry(`entry ${i}`))));
      expect(await appender.add(entry("entry 0"))).toEqual({ index: added[0]?.index, isDup: true });
    }));

  it("returns the original index for a repeated entry", () =>
    withAppender({}, async (appender) => {
      expect(await appender.add(entry("a"))).toEqual({ index: 0n, isDup: false });
      expect(await appender.add(entry("a"))).toEqual({ index: 0n, isDup: true });
      expect(await appender.add(entry("b"))).toEqual({ index: 1n, isDup: false });
    }));

  it("does not sequence a duplicate again", async () => {
    const { driver, sequenced } = countingSequencer();
    await withAppender({ overrides: { driver } }, async (appender) => {
      await appender.add(entry("a"));
      await appender.add(entry("a"));
      expect(sequenced()).toBe(1);
    });
  });

  it("shares one sequencing between concurrent duplicates", async () => {
    const { driver, sequenced } = countingSequencer();
    await withAppender({ overrides: { driver } }, async (appender) => {
      expect(await Promise.all([appender.add(entry("a")), appender.add(entry("a"))])).toEqual([
        { index: 0n, isDup: false },
        { index: 0n, isDup: true },
      ]);
      expect(sequenced()).toBe(1);
    });
  });

  it("forgets an entry whose add failed so it can be retried", async () => {
    const memory = createMemoryDriver();
    let failNext = true;
    const driver: LogDriver = {
      ...memory,
      sequence: async (entries) => {
        if (failNext) {
          failNext = false;
          throw new Error("transient storage failure");
        }
        return memory.sequence(entries);
      },
    };
    await withAppender({ overrides: { driver } }, async (appender) => {
      await expect(appender.add(entry("a"))).rejects.toThrow("transient storage failure");
      expect(await appender.add(entry("a"))).toEqual({ index: 0n, isDup: false });
    });
  });

  it("forgets the least recently used entries beyond its capacity", () =>
    withAppender({ overrides: { antispam: { inMemoryEntries: 2 } } }, async (appender) => {
      await appender.add(entry("a"));
      await appender.add(entry("b"));
      await appender.add(entry("a"));
      await appender.add(entry("c"));
      expect(await appender.add(entry("a"))).toEqual({ index: 0n, isDup: true });
      expect(await appender.add(entry("b"))).toEqual({ index: 3n, isDup: false });
    }));

  it("sequences duplicates again when antispam is not configured", async () => {
    const appender = createAppender({
      driver: createMemoryDriver(),
      signer: logSigner(),
      batching: { writeAtSize: 1 },
    });
    try {
      await appender.add(entry("a"));
      expect(await appender.add(entry("a"))).toEqual({ index: 1n, isDup: false });
    } finally {
      await appender.shutdown();
    }
  });
});

const identityOf = (text: string): string => toHex(sha256(entry(text)));

const lookupOnly = (lookup: AntispamStore["lookup"]): AntispamStore => ({
  lookup,
  followedSize: async () => 0n,
  record: async () => undefined,
});

const storeKnowing = (known: Readonly<Record<string, bigint>>): AntispamStore =>
  lookupOnly(async (identity) => known[toHex(identity)]);

describe("consulting a persistent antispam store", () => {
  it("returns the stored index for an entry the store already knows", async () => {
    const { driver, sequenced } = countingSequencer();
    await withAppender(
      { overrides: { driver, antispam: { store: storeKnowing({ [identityOf("a")]: 7n }) } } },
      async (appender) => {
        expect(await appender.add(entry("a"))).toEqual({ index: 7n, isDup: true });
      },
    );
    expect(sequenced()).toBe(0);
  });

  it("sequences entries the store does not know", () =>
    withAppender({ overrides: { antispam: { store: storeKnowing({}) } } }, async (appender) => {
      expect(await appender.add(entry("a"))).toEqual({ index: 0n, isDup: false });
    }));

  it("rejects the add when the store cannot be consulted", () =>
    withAppender(
      {
        overrides: {
          antispam: {
            store: lookupOnly(async () => {
              throw new Error("antispam store unavailable");
            }),
          },
        },
      },
      async (appender) => {
        await expect(appender.add(entry("a"))).rejects.toThrow("antispam store unavailable");
      },
    ));
});

describe("following the log into the antispam store", () => {
  it("records integrated entries in the store", async () => {
    const store = createMemoryAntispamStore();
    await withAppender({ overrides: { antispam: { store } } }, async (appender) => {
      await appender.add(entry("a"));
      await appender.add(entry("b"));
    });
    expect(await store.followedSize()).toBe(2n);
    expect(await store.lookup(sha256(entry("b")))).toBe(1n);
  });

  it("follows entries still waiting in a batch when shutdown starts", async () => {
    const store = createMemoryAntispamStore();
    const appender = appenderWith({ batching: { writeAtSize: 100, writeAtAge: 60_000 }, antispam: { store } });
    const adds = ["a", "b", "c"].map((text) => appender.add(entry(text)));
    await new Promise((resolve) => setImmediate(resolve));
    await appender.shutdown();
    expect((await Promise.all(adds)).map(({ index }) => index)).toEqual([0n, 1n, 2n]);
    expect(await store.followedSize()).toBe(3n);
  });

  it("catches a duplicate from an earlier appender session", async () => {
    const driver = createMemoryDriver();
    const store = createMemoryAntispamStore();
    await withAppender({ overrides: { driver, antispam: { store } } }, async (first) => {
      await first.add(entry("a"));
    });
    await withAppender({ overrides: { driver, antispam: { store } } }, async (second) => {
      expect(await second.add(entry("a"))).toEqual({ index: 0n, isDup: true });
      expect(await second.add(entry("b"))).toEqual({ index: 1n, isDup: false });
    });
  });

  it("follows entries spread across several bundles", async () => {
    const store = createMemoryAntispamStore();
    await withAppender({ overrides: { batching: { writeAtSize: 256, writeAtAge: 0 }, antispam: { store } } }, async (appender) => {
      await Promise.all(Array.from({ length: 300 }, (_, i) => appender.add(entry(`e${i}`))));
    });
    expect(await store.followedSize()).toBe(300n);
    expect(await store.lookup(sha256(entry("e299")))).toBe(299n);
  });

  it("follows a single integration that spans several bundles, starting part way through one", async () => {
    const driver = createMemoryDriver();
    const store = createMemoryAntispamStore();
    const session = (from: number, count: number) =>
      withAppender({ overrides: { driver, batching: { writeAtSize: count, writeAtAge: 0 }, antispam: { store } } }, async (appender) => {
        await Promise.all(Array.from({ length: count }, (_, i) => appender.add(entry(`e${from + i}`))));
      });
    await session(0, 600);
    await session(600, 423);
    expect(await store.followedSize()).toBe(1023n);
    expect(await store.lookup(sha256(entry("e599")))).toBe(599n);
    expect(await store.lookup(sha256(entry("e1022")))).toBe(1022n);
  });

  it("reads nothing back when there is nothing new to follow", async () => {
    const memory = createMemoryDriver();
    const store = createMemoryAntispamStore();
    await withAppender({ overrides: { driver: memory, antispam: { store } } }, async (appender) => {
      await appender.add(entry("a"));
    });
    const read: unknown[] = [];
    const driver: LogDriver = {
      ...memory,
      readEntryBundle: async (address) => {
        read.push(address);
        return memory.readEntryBundle(address);
      },
    };
    await withAppender({ overrides: { driver, antispam: { store } } }, async () => undefined);
    expect(read).toEqual([]);
  });

  it("tries following again on shutdown after a failure", async () => {
    const store = createMemoryAntispamStore();
    const failures: unknown[] = [];
    const follows: bigint[] = [];
    const failingOnce: AntispamStore = {
      ...store,
      followedSize: async () => {
        const size = await store.followedSize();
        follows.push(size);
        return size;
      },
      record: async (entries, size) => {
        if (failures.length === 0) {
          throw new Error("antispam store briefly unavailable");
        }
        await store.record(entries, size);
      },
    };
    await withAppender({ overrides: { antispam: { store: failingOnce }, onError: (error) => failures.push(error) } }, async (appender) => {
      await vi.waitFor(() => expect(follows).toHaveLength(1));
      await appender.add(entry("a"));
      await vi.waitFor(() => expect(failures).toHaveLength(1));
    });
    expect(await store.followedSize()).toBe(1n);
  });

  it("reports a store that fails to record", async () => {
    const reported: unknown[] = [];
    const store = createMemoryAntispamStore();
    await withAppender(
      {
        overrides: {
          antispam: {
            store: {
              ...store,
              record: async () => {
                throw new Error("antispam store is read-only");
              },
            },
          },
          onError: (error) => {
            reported.push(error);
          },
        },
      },
      async (appender) => {
        await appender.add(entry("a"));
      },
    );
    expect(String(reported[0])).toContain("antispam store is read-only");
  });
});

const DEFAULT_ANTISPAM_PUSHBACK_THRESHOLD = 2048;

const gatedStore = (): { store: AntispamStore; release: () => void } => {
  const memory = createMemoryAntispamStore();
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    store: {
      ...memory,
      record: async (entries, followedSize) => {
        await gate;
        await memory.record(entries, followedSize);
      },
    },
    release: () => release(),
  };
};

const integratedTo = async (appender: { reader: { integratedSize: () => Promise<bigint> } }, size: bigint) => {
  await vi.waitFor(
    async () => {
      expect(await appender.reader.integratedSize()).toBe(size);
    },
    { timeout: 15_000 },
  );
};

describe("pushing back when the antispam follower lags", () => {
  it("refuses entries while the follower is beyond the threshold", async () => {
    const { store, release } = gatedStore();
    await withAppender({ overrides: { antispam: { store, pushbackThreshold: 2 } }, beforeShutdown: release }, async (appender) => {
      await appender.add(entry("a"));
      await appender.add(entry("b"));
      await appender.add(entry("c"));
      await integratedTo(appender, 3n);
      const refused = appender.add(entry("d"));
      await expect(refused).rejects.toBeInstanceOf(PushbackAntispamError);
      await expect(refused).rejects.toBeInstanceOf(PushbackError);
      await expect(refused).rejects.toMatchObject({ name: "PushbackAntispamError", message: "antispam follower is too far behind" });
    });
  });

  it("accepts entries again once the follower catches up", async () => {
    const { store, release } = gatedStore();
    await withAppender({ overrides: { antispam: { store, pushbackThreshold: 2 } }, beforeShutdown: release }, async (appender) => {
      await appender.add(entry("a"));
      await appender.add(entry("b"));
      await appender.add(entry("c"));
      await integratedTo(appender, 3n);
      release();
      await vi.waitFor(async () => {
        expect(await store.followedSize()).toBe(3n);
      });
      expect(await appender.add(entry("d"))).toEqual({ index: 3n, isDup: false });
    });
  });

  it(
    "allows a lag of exactly 2048 entries by default, and refuses beyond it",
    async () => {
      const { store, release } = gatedStore();
      await withAppender(
        { overrides: { batching: { writeAtSize: 256, writeAtAge: 0 }, antispam: { store } }, beforeShutdown: release },
        async (appender) => {
          const addMany = (from: number, count: number) =>
            Promise.all(Array.from({ length: count }, (_, i) => appender.add(entry(`e${from + i}`))));
          await addMany(0, DEFAULT_ANTISPAM_PUSHBACK_THRESHOLD);
          await integratedTo(appender, BigInt(DEFAULT_ANTISPAM_PUSHBACK_THRESHOLD));
          await addMany(DEFAULT_ANTISPAM_PUSHBACK_THRESHOLD, 1);
          await integratedTo(appender, BigInt(DEFAULT_ANTISPAM_PUSHBACK_THRESHOLD + 1));
          await expect(appender.add(entry("one too many"))).rejects.toThrow(
            "antispam follower is too far behind",
          );
        },
      );
    },
    20_000,
  );
});
