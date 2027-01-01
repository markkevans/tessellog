import { concatBytes } from "@noble/hashes/utils.js";
import { decodeBundle, leafHash } from "@tessellog/core";
import { describe, expect, it, vi } from "vitest";
import { createAppender, createMemoryDriver, type Appender, type AppenderOptions } from "../src/index.js";
import type { LogDriver } from "../src/driver-contract.js";
import { logSigner } from "./fixtures/keys.js";

const entry = (text: string): Uint8Array => new TextEncoder().encode(text);

const UNBATCHED = { writeAtSize: 1 } as const;

const withAppender = async (
  overrides: Partial<AppenderOptions>,
  test: (appender: Appender) => Promise<void>,
): Promise<void> => {
  const appender = createAppender({ driver: createMemoryDriver(), signer: logSigner(), batching: UNBATCHED, ...overrides });
  try {
    await test(appender);
  } finally {
    await appender.shutdown();
  }
};

describe("appending entries", () => {
  it("assigns contiguous indices from zero", () =>
    withAppender({}, async (appender) => {
      const indices = [
        await appender.add(entry("first")),
        await appender.add(entry("second")),
        await appender.add(entry("third")),
      ];
      expect(indices).toEqual([
        { index: 0n, isDup: false },
        { index: 1n, isDup: false },
        { index: 2n, isDup: false },
      ]);
    }));

  it("assigns distinct indices to concurrent adds", () =>
    withAppender({}, async (appender) => {
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, i) => appender.add(entry(`entry ${i}`))),
      );
      expect(results.map(({ index }) => index).sort((a, b) => Number(a - b))).toEqual(
        Array.from({ length: 10 }, (_, i) => BigInt(i)),
      );
    }));
});

const entries = (count: number): readonly Uint8Array[] =>
  Array.from({ length: count }, (_, i) => entry(`entry ${i}`));

const addOneThenAnother = async (appender: Appender): Promise<void> => {
  await appender.add(entry("entry 0"));
  await vi.waitFor(() => expect(appender.status().integratedSize).toBe(1n));
  await appender.add(entry("entry 1"));
};

const addAll = async (appender: Appender, toAdd: readonly Uint8Array[]): Promise<void> => {
  await toAdd.reduce<Promise<unknown>>(
    async (previous, next) => {
      await previous;
      return appender.add(next);
    },
    Promise.resolve(),
  );
};

const integratedTo = async (appender: Appender, size: bigint): Promise<void> => {
  await vi.waitFor(async () => {
    expect(await appender.reader.integratedSize()).toBe(size);
  });
};

describe("integrating appended entries", () => {
  it("starts with an empty integrated tree", () =>
    withAppender({}, async (appender) => {
      expect(await appender.reader.integratedSize()).toBe(0n);
    }));

  it("stores added entries in an entry bundle", () =>
    withAppender({}, async (appender) => {
      const added = entries(3);
      await addAll(appender, added);
      await integratedTo(appender, 3n);
      const bundle = await appender.reader.readEntryBundle({ index: 0n, width: 3 });
      expect(bundle && decodeBundle(bundle)).toEqual({ ok: true, value: added });
    }));

  it("stores the leaf hash of each entry in level-0 tiles", () =>
    withAppender({}, async (appender) => {
      const added = entries(3);
      await addAll(appender, added);
      await integratedTo(appender, 3n);
      expect(await appender.reader.readTile({ level: 0, index: 0n, width: 3 })).toEqual(
        concatBytes(...added.map(leafHash)),
      );
    }));

  it("fills a tile and bundle before starting the next", () =>
    withAppender({}, async (appender) => {
      const added = entries(300);
      await addAll(appender, added);
      await integratedTo(appender, 300n);
      const fullBundle = await appender.reader.readEntryBundle({ index: 0n, width: 256 });
      const partialBundle = await appender.reader.readEntryBundle({ index: 1n, width: 44 });
      expect(fullBundle && decodeBundle(fullBundle)).toEqual({ ok: true, value: added.slice(0, 256) });
      expect(partialBundle && decodeBundle(partialBundle)).toEqual({ ok: true, value: added.slice(256) });
      expect(await appender.reader.readTile({ level: 0, index: 1n, width: 44 })).toEqual(
        concatBytes(...added.slice(256).map(leafHash)),
      );
    }));

  it("reports nothing for tiles and bundles that do not exist", () =>
    withAppender({}, async (appender) => {
      expect(await appender.reader.readTile({ level: 0, index: 0n, width: 1 })).toBeUndefined();
      expect(await appender.reader.readEntryBundle({ index: 0n, width: 1 })).toBeUndefined();
    }));
});

describe("reporting integration failures", () => {
  const withFailing = async (
    overrides: Partial<LogDriver>,
    test: (appender: Appender, reported: readonly unknown[]) => Promise<void>,
  ): Promise<void> => {
    const reported: unknown[] = [];
    await withAppender(
      {
        driver: { ...createMemoryDriver(), ...overrides },
        onError: (error) => {
          reported.push(error);
        },
      },
      (appender) => test(appender, reported),
    );
  };

  it("reports a partial tile missing from storage", () =>
    withFailing({ readTile: async () => undefined }, async (appender, reported) => {
      await addOneThenAnother(appender);
      await vi.waitFor(() => {
        expect(String(reported[0])).toContain("missing tile tile/0/000.p/1");
      });
    }));

  it("reports a partial entry bundle missing from storage", () =>
    withFailing({ readEntryBundle: async () => undefined }, async (appender, reported) => {
      await addOneThenAnother(appender);
      await vi.waitFor(() => {
        expect(String(reported[0])).toContain("missing entry bundle tile/entries/000.p/1");
      });
    }));

  it("reports a corrupt entry bundle in storage", () =>
    withFailing({ readEntryBundle: async () => Uint8Array.of(0x00) }, async (appender, reported) => {
      await addOneThenAnother(appender);
      await vi.waitFor(() => {
        expect(String(reported[0])).toContain("corrupt entry bundle tile/entries/000.p/1");
      });
    }));

  it("logs failures to the console by default", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await withAppender({ driver: { ...createMemoryDriver(), readTile: async () => undefined } }, async (appender) => {
        await addOneThenAnother(appender);
        await vi.waitFor(() => {
          expect(consoleError).toHaveBeenCalledWith(
            "tessellog background task failed",
            expect.objectContaining({ message: expect.stringContaining("missing tile tile/0/000.p/1") }),
          );
        });
      });
    } finally {
      consoleError.mockRestore();
    }
  });
});

describe("reporting tiles of the wrong length", () => {
  it("reports a truncated partial tile in storage", async () => {
    const reported: unknown[] = [];
    const memory = createMemoryDriver();
    await withAppender(
      {
        driver: { ...memory, readTile: async (address) => (await memory.readTile(address))?.slice(1) },
        onError: (error) => {
          reported.push(error);
        },
      },
      async (appender) => {
        await addOneThenAnother(appender);
        await vi.waitFor(() => {
          expect(String(reported[0])).toContain("tile tile/0/000.p/1 has 31 bytes, want 32");
        });
      },
    );
  });
});

describe("recovering entries a previous writer sequenced", () => {
  it("integrates them as soon as it starts, without waiting for a new entry", async () => {
    const driver = createMemoryDriver();
    await driver.sequence([entry("left behind 0"), entry("left behind 1")]);
    vi.useFakeTimers();
    try {
      const appender = createAppender({ driver, signer: logSigner() });
      try {
        await vi.advanceTimersByTimeAsync(0);
        expect((await driver.readTreeState()).size).toBe(2n);
      } finally {
        await appender.shutdown();
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
