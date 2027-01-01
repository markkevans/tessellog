import { messageOf } from "@tessellog/core/internal";
import { describe, expect, it, vi } from "vitest";
import { createAppender, createMemoryDriver } from "../src/index.js";
import type { LogDriver, SequencedBatch } from "../src/driver-contract.js";
import { logSigner } from "./fixtures/keys.js";

const entry = (text: string): Uint8Array => new TextEncoder().encode(text);

const storingBatches = (stored: readonly SequencedBatch[]): LogDriver => ({
  ...createMemoryDriver(),
  readSequenced: async (fromIndex) =>
    stored.filter(({ firstIndex, entries }) => firstIndex + BigInt(entries.length) > fromIndex),
});

const appenderOver = (driver: LogDriver, onError: (error: unknown) => void) =>
  createAppender({ driver, signer: logSigner(), checkpointInterval: 10, onError });

const errorsWhileRunning = async (driver: LogDriver): Promise<readonly string[]> => {
  const errors: string[] = [];
  const appender = appenderOver(driver, (error) => errors.push(messageOf(error)));
  await vi.waitFor(() => expect(errors.length).toBeGreaterThan(0));
  await appender.shutdown();
  return errors;
};

describe("integrating sequenced entries", () => {
  it("refuses to integrate when a stored batch is missing, rather than shifting later entries", async () => {
    const driver = storingBatches([
      { firstIndex: 0n, entries: [entry("a0"), entry("a1")] },
      { firstIndex: 4n, entries: [entry("c4")] },
    ]);
    const errors = await errorsWhileRunning(driver);
    expect(errors[0]).toBe("sequenced entries are missing from index 2: the next stored entry is at index 4");
    expect((await driver.readTreeState()).size).toBe(0n);
  });

  it("refuses when the first stored entry is beyond the tree", async () => {
    const errors = await errorsWhileRunning(storingBatches([{ firstIndex: 3n, entries: [entry("d3")] }]));
    expect(errors[0]).toBe("sequenced entries are missing from index 0: the next stored entry is at index 3");
  });

  it("refuses overlapping batches that claim the same index", async () => {
    const errors = await errorsWhileRunning(
      storingBatches([
        { firstIndex: 0n, entries: [entry("a0"), entry("a1")] },
        { firstIndex: 1n, entries: [entry("b1")] },
      ]),
    );
    expect(errors[0]).toBe("sequenced batches overlap: index 1 is stored more than once");
  });

  it("skips entries a driver returns from before the tree's size", async () => {
    const memory = createMemoryDriver();
    const driver: LogDriver = { ...memory, readSequenced: () => memory.readSequenced(0n) };
    const errors: unknown[] = [];
    const appender = createAppender({ driver, signer: logSigner(), batching: { writeAtSize: 1 }, onError: (error) => errors.push(error) });
    await appender.add(entry("a"));
    await vi.waitFor(async () => expect(await appender.reader.integratedSize()).toBe(1n));
    await appender.add(entry("b"));
    await vi.waitFor(async () => expect(await appender.reader.integratedSize()).toBe(2n));
    await appender.shutdown();
    expect(errors).toEqual([]);
  });

  it("writes nothing when there is nothing new to integrate", async () => {
    const memory = createMemoryDriver();
    const writes: bigint[] = [];
    const driver: LogDriver = {
      ...memory,
      writeIntegration: async (update) => {
        writes.push(update.size);
        await memory.writeIntegration(update);
      },
    };
    await createAppender({ driver, signer: logSigner() }).shutdown();
    expect(writes).toEqual([]);
  });

});
