import { describe, expect, it } from "vitest";
import { createAppender, createMemoryDriver, EntryTooLargeError, type Appender } from "../src/index.js";
import type { LogDriver } from "../src/driver-contract.js";
import { logSigner } from "./fixtures/keys.js";

const TLOG_TILES_ENTRY_LIMIT = 65_535;

const countingSequencer = (): { driver: LogDriver; sequenced: () => number } => {
  const memory = createMemoryDriver();
  let count = 0;
  return {
    driver: {
      ...memory,
      sequence: async (entries) => {
        count += entries.length;
        return memory.sequence(entries);
      },
    },
    sequenced: () => count,
  };
};

const withAppender = async (driver: LogDriver, test: (appender: Appender) => Promise<void>): Promise<void> => {
  const appender = createAppender({ driver, signer: logSigner(), batching: { writeAtSize: 1 } });
  try {
    await test(appender);
  } finally {
    await appender.shutdown();
  }
};

describe("limiting entry size", () => {
  it("accepts an entry at the tlog-tiles limit of 65,535 bytes", () =>
    withAppender(createMemoryDriver(), async (appender) => {
      expect(await appender.add(new Uint8Array(TLOG_TILES_ENTRY_LIMIT))).toEqual({ index: 0n, isDup: false });
    }));

  it("rejects a larger entry before sequencing it", async () => {
    const { driver, sequenced } = countingSequencer();
    await withAppender(driver, async (appender) => {
      const rejected = appender.add(new Uint8Array(TLOG_TILES_ENTRY_LIMIT + 1));
      await expect(rejected).rejects.toBeInstanceOf(EntryTooLargeError);
      await expect(rejected).rejects.toMatchObject({ name: "EntryTooLargeError", message: "entry of 65536 bytes exceeds the 65535-byte limit" });
    });
    expect(sequenced()).toBe(0);
  });
});
