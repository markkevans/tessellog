import { describe, expect, it, vi } from "vitest";
import { createAppender, createMemoryDriver, type LogDriver } from "../src/index.js";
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
