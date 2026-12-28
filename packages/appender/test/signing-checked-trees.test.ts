import { encodeBundle } from "@tessellog/core";
import { describe, expect, it, vi } from "vitest";
import { CheckpointChangedError, createAppender, createMemoryDriver, type LogDriver } from "../src/index.js";
import { logSigner } from "./fixtures/keys.js";

const entry = (text: string): Uint8Array => new TextEncoder().encode(text);

const FORGED_ROOT = new Uint8Array(32).fill(0xab);

const appenderOn = (driver: LogDriver, errors: string[] = []) =>
  createAppender({
    driver,
    signer: logSigner(),
    batching: { maxSize: 1 },
    checkpointInterval: 10,
    onError: (error) => errors.push(error instanceof Error ? error.message : String(error)),
  });

const errorsAfterRestart = async (driver: LogDriver): Promise<readonly string[]> => {
  const errors: string[] = [];
  const appender = appenderOn(driver, errors);
  await vi.waitFor(() => expect(errors.length).toBeGreaterThan(0));
  await appender.shutdown();
  return errors;
};

describe("signing only a tree the stored tiles reproduce", () => {
  it("refuses a tree state the tiles don't back, when the stored checkpoint is for the empty tree", async () => {
    const driver = createMemoryDriver();
    const first = appenderOn(driver);
    await first.awaitPublication(0n, { signal: AbortSignal.timeout(50) }).catch(() => undefined);
    await vi.waitFor(async () => expect(await driver.readCheckpoint()).toBeDefined());
    await first.shutdown();
    const empty = await driver.readCheckpoint();
    await driver.writeIntegration({ fromSize: 0n, size: 3n, rootHash: FORGED_ROOT, tiles: [], bundles: [] });
    const errors = await errorsAfterRestart(driver);
    expect(errors[0]).toBe("missing tile tile/0/000.p/3");
    expect(await driver.readCheckpoint()).toEqual(empty);
  });

  it("refuses a recorded root the tiles don't reproduce, when the stored checkpoint has been deleted", async () => {
    const memory = createMemoryDriver();
    const first = appenderOn(memory);
    const added = await Promise.all(["a", "b", "c"].map((text) => first.add(entry(text))));
    await first.awaitPublication(added.at(-1)?.index ?? 0n);
    await first.shutdown();
    await memory.writeIntegration({ fromSize: 3n, size: 3n, rootHash: FORGED_ROOT, tiles: [], bundles: [] });
    const withoutCheckpoint: LogDriver = {
      ...memory,
      readCheckpoint: async () => undefined,
      writeCheckpoint: async (checkpoint) => memory.writeCheckpoint(checkpoint, await memory.readCheckpoint()),
    };
    const before = await memory.readCheckpoint();
    const errors = await errorsAfterRestart(withoutCheckpoint);
    expect(errors[0]).toBe("the stored tiles don't reproduce the tree's recorded root at size 3: has storage been altered?");
    expect(await memory.readCheckpoint()).toEqual(before);
  });
});

describe("publishing the first checkpoint", () => {
  it("publishes a new log's empty checkpoint before integrating anything", async () => {
    const memory = createMemoryDriver();
    const calls: string[] = [];
    const driver: LogDriver = {
      ...memory,
      writeCheckpoint: async (checkpoint, replaces) => {
        calls.push(`checkpoint ${new TextDecoder().decode(checkpoint).split("\n")[1]}`);
        await memory.writeCheckpoint(checkpoint, replaces);
      },
      writeIntegration: async (update) => {
        calls.push(`integrate to ${update.size}`);
        await memory.writeIntegration(update);
      },
    };
    const appender = createAppender({ driver, signer: logSigner(), batching: { maxSize: 1 }, checkpointInterval: 60_000 });
    await appender.add(entry("a"));
    await vi.waitFor(() => expect(calls).toContain("integrate to 1"));
    await appender.shutdown();
    expect(calls.slice(0, 2)).toEqual(["checkpoint 0", "integrate to 1"]);
  });

  const integratedWithoutCheckpoint = async (): Promise<LogDriver> => {
    const memory = createMemoryDriver();
    const first = appenderOn(memory);
    const added = await Promise.all(["a", "b", "c"].map((text) => first.add(entry(text))));
    await first.awaitPublication(added.at(-1)?.index ?? 0n);
    await first.shutdown();
    const stored: { checkpoint: Uint8Array | undefined } = { checkpoint: undefined };
    return {
      ...memory,
      readCheckpoint: async () => stored.checkpoint,
      writeCheckpoint: async (checkpoint, replaces) => {
        if (replaces !== stored.checkpoint) throw new CheckpointChangedError();
        stored.checkpoint = checkpoint;
      },
    };
  };

  it("refuses to sign when no checkpoint is stored but the tree already holds entries", async () => {
    const driver = await integratedWithoutCheckpoint();
    const errors = await errorsAfterRestart(driver);
    expect(errors[0]).toBe(
      "no checkpoint is stored, but the tree already holds 3 entries: if this storage was just filled by a migration, start the appender once with firstPublication: true; otherwise the checkpoint has been deleted, so restore it rather than signing a new one",
    );
    expect(await driver.readCheckpoint()).toBeUndefined();
  });

  it("signs that first checkpoint when the operator says it is the first publication", async () => {
    const driver = await integratedWithoutCheckpoint();
    const appender = createAppender({ driver, signer: logSigner(), checkpointInterval: 10, firstPublication: true });
    const checkpoint = await appender.awaitPublication(2n);
    await appender.shutdown();
    expect(new TextDecoder().decode(checkpoint).split("\n")[1]).toBe("3");
  });
});

describe("extending only an entry bundle that matches its tile", () => {
  it.each([
    { problem: "whose entries were altered", stored: ["a", "EVIL", "c"], error: "the stored entry bundle tile/entries/000.p/3 doesn't match its tile: has storage been altered?" },
    { problem: "that has lost its last entry", stored: ["a", "b"], error: "the stored entry bundle tile/entries/000.p/3 holds 2 entries, not 3: has storage been altered?" },
    { problem: "that has gained an entry", stored: ["a", "b", "c", "d"], error: "the stored entry bundle tile/entries/000.p/3 holds 4 entries, not 3: has storage been altered?" },
  ])("refuses to extend a partial bundle $problem, and writes no bundle from it", async ({ stored, error }) => {
    const memory = createMemoryDriver();
    const first = appenderOn(memory);
    const added = await Promise.all(["a", "b", "c"].map((text) => first.add(entry(text))));
    await first.awaitPublication(2n);
    await first.shutdown();
    expect(added.map(({ index }) => index)).toEqual([0n, 1n, 2n]);
    const altered = encodeBundle(stored.map(entry));
    const written: string[] = [];
    const driver: LogDriver = {
      ...memory,
      readEntryBundle: async (address) => (address.index === 0n && address.width === 3 ? altered : memory.readEntryBundle(address)),
      writeIntegration: async (update) => {
        written.push(...update.bundles.map(({ width }) => `bundle width ${width}`));
        await memory.writeIntegration(update);
      },
    };
    const errors: string[] = [];
    const second = appenderOn(driver, errors);
    await second.add(entry("d"));
    await vi.waitFor(() => expect(errors.length).toBeGreaterThan(0));
    await second.shutdown();
    expect([errors[0], written]).toEqual([error, []]);
  });
});
