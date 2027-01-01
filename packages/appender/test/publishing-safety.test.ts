import { signNote } from "@tessellog/core";
import { messageOf } from "@tessellog/core/internal";
import { describe, expect, it, vi } from "vitest";
import { createAppender, createMemoryDriver } from "../src/index.js";
import type { LogDriver } from "../src/driver-contract.js";
import { logSigner, signerFor, WITNESS_ONE_COSIGNER_SKEY } from "./fixtures/keys.js";
import { entry, publishedLog } from "./fixtures/logs.js";


const errorsAfterAdding = async (driver: LogDriver, text: string): Promise<readonly string[]> => {
  const errors: string[] = [];
  const appender = createAppender({
    driver,
    signer: logSigner(),
    batching: { writeAtSize: 1 },
    checkpointInterval: 10,
    onError: (error) => errors.push(messageOf(error)),
  });
  await appender.add(entry(text));
  await vi.waitFor(() => expect(errors.length).toBeGreaterThan(0));
  await appender.shutdown();
  return errors;
};

describe("signing only a tree consistent with what was published before", () => {
  it("refuses to publish a tree that isn't consistent with the checkpoint already in storage", async () => {
    const forked = await publishedLog(["x", "y"]);
    const { driver } = await publishedLog(["a", "b", "c"]);
    await driver.writeCheckpoint(forked.checkpoint, await driver.readCheckpoint());
    const errors = await errorsAfterAdding(driver, "d");
    expect(errors[0]).toBe(
      "the tree at size 4 is not consistent with the last published checkpoint at size 2: calculated root does not match expected root. Has storage been altered?",
    );
    expect(await driver.readCheckpoint()).toEqual(forked.checkpoint);
  });

  it("refuses to integrate a tree that is behind the published checkpoint", async () => {
    const ahead = await publishedLog(["a", "b", "c", "d", "e"]);
    const { driver } = await publishedLog(["a", "b", "c"]);
    await driver.writeCheckpoint(ahead.checkpoint, await driver.readCheckpoint());
    const errors = await errorsAfterAdding(driver, "f");
    expect(errors[0]).toBe(
      "the tree (size 3) is behind the published checkpoint (size 5): was storage restored from an older backup?",
    );
    expect((await driver.readTreeState()).size).toBe(3n);
  });

  it("refuses to publish once the tree falls behind what it already published", async () => {
    const memory = createMemoryDriver();
    const readTreeState = vi.fn(() => memory.readTreeState());
    const driver: LogDriver = { ...memory, readTreeState };
    const errors: string[] = [];
    const appender = createAppender({
      driver,
      signer: logSigner(),
      batching: { writeAtSize: 1 },
      checkpointInterval: 10,
      onError: (error) => errors.push(messageOf(error)),
    });
    await Promise.all(["a", "b", "c"].map((text) => appender.add(entry(text))));
    await appender.awaitPublication(2n);
    const older = await memory.readTreeState();
    await Promise.all(["d", "e"].map((text) => appender.add(entry(text))));
    await appender.awaitPublication(4n);
    readTreeState.mockResolvedValue(older);
    await vi.waitFor(() => expect(errors.length).toBeGreaterThan(0));
    await appender.shutdown();
    expect(errors[0]).toBe("the tree (size 3) is behind the published checkpoint (size 5): was storage restored from an older backup?");
  });

  it("refuses to publish over an empty checkpoint in storage whose root is not the empty tree's", async () => {
    const driver = createMemoryDriver();
    const signed = await signNote({ text: "PeterNeumann\n0\nAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=\n", signers: [logSigner()] });
    await driver.writeCheckpoint(new TextEncoder().encode(signed.ok ? signed.value : ""), undefined);
    const errors = await errorsAfterAdding(driver, "a");
    expect(errors[0]).toBe(
      "the tree at size 1 is not consistent with the last published checkpoint at size 0: an empty checkpoint must have the empty root. Has storage been altered?",
    );
  });

  it("refuses a checkpoint in storage that belongs to another log", async () => {
    const other = await publishedLog(["x"], signerFor(WITNESS_ONE_COSIGNER_SKEY));
    const { driver } = await publishedLog(["a"]);
    await driver.writeCheckpoint(other.checkpoint, await driver.readCheckpoint());
    const errors = await errorsAfterAdding(driver, "b");
    expect(errors[0]).toBe("the stored checkpoint is for WitnessOne, not PeterNeumann");
  });

  it("refuses a checkpoint in storage that can't be read", async () => {
    const { driver } = await publishedLog(["a"]);
    await driver.writeCheckpoint(entry("not a checkpoint\n\n— PeterNeumann AAAA\n"), await driver.readCheckpoint());
    const errors = await errorsAfterAdding(driver, "b");
    expect(errors[0]).toMatch(/^the stored checkpoint can't be read: /);
  });

  it("refuses to publish a tree whose root changed at the size it last published", async () => {
    const forked = await publishedLog(["x", "y", "z"]);
    const { driver } = await publishedLog(["a", "b", "c"]);
    await driver.writeCheckpoint(forked.checkpoint, await driver.readCheckpoint());
    const errors: string[] = [];
    const appender = createAppender({
      driver,
      signer: logSigner(),
      checkpointInterval: 10,
      checkpointRepublishInterval: 10,
      onError: (error) => errors.push(messageOf(error)),
    });
    await vi.waitFor(() => expect(errors.length).toBeGreaterThan(0));
    await appender.shutdown();
    expect(errors[0]).toBe(
      "the tree at size 3 is not consistent with the last published checkpoint at size 3: calculated root does not match expected root. Has storage been altered?",
    );
  });

  it("refuses to overwrite a checkpoint that another writer published in the meantime", async () => {
    const driver = createMemoryDriver();
    const errors: string[] = [];
    const appender = createAppender({
      driver,
      signer: logSigner(),
      batching: { writeAtSize: 1 },
      checkpointInterval: 10,
      onError: (error) => errors.push(messageOf(error)),
    });
    const first = await appender.add(entry("a"));
    const published = await appender.awaitPublication(first.index);
    const newer = entry("a newer checkpoint from another writer\n");
    await driver.writeCheckpoint(newer, published);
    await appender.add(entry("b"));
    await vi.waitFor(() => expect(errors.length).toBeGreaterThan(0));
    await appender.shutdown();
    expect(errors[0]).toBe("the checkpoint changed while publishing: is another writer running?");
    expect(await driver.readCheckpoint()).toEqual(newer);
  });
});

describe("recovering from a checkpoint write that landed but reported an error", () => {
  const landingThenFailing = (driver: LogDriver, failOnCall: number): LogDriver => {
    const calls = { count: 0 };
    return {
      ...driver,
      writeCheckpoint: async (checkpoint, replaces) => {
        calls.count += 1;
        await driver.writeCheckpoint(checkpoint, replaces);
        if (calls.count === failOnCall) {
          throw new Error("timed out after writing");
        }
      },
    };
  };

  it("adopts the checkpoint it finds it wrote, and keeps publishing", async () => {
    const memory = createMemoryDriver();
    const errors: string[] = [];
    const appender = createAppender({
      driver: landingThenFailing(memory, 2),
      signer: logSigner(),
      batching: { writeAtSize: 1 },
      checkpointInterval: 10,
      onError: (error) => errors.push(messageOf(error)),
    });
    await appender.awaitPublication((await appender.add(entry("a"))).index);
    const last = await appender.add(entry("b"));
    await appender.awaitPublication(last.index, { signal: AbortSignal.timeout(2_000) });
    await appender.shutdown();
    expect(errors).toEqual(["timed out after writing"]);
  });

  it("still stops when storage holds a checkpoint it didn't write", async () => {
    const { driver } = await publishedLog(["a", "b"]);
    const other = await publishedLog(["x"]);
    const errors = await errorsAfterAdding(
      {
        ...driver,
        writeCheckpoint: async (checkpoint, replaces) => {
          await driver.writeCheckpoint(other.checkpoint, await driver.readCheckpoint());
          await driver.writeCheckpoint(checkpoint, replaces);
        },
      },
      "c",
    );
    expect(errors[0]).toBe("the checkpoint changed while publishing: is another writer running?");
  });
});
