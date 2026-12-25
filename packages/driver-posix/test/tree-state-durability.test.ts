import { createAppender } from "@tessellog/appender";
import { encodeBundle } from "@tessellog/core";
import { describe, expect, it, vi } from "vitest";
import { openPosixDriver } from "../src/index.js";
import { logSigner } from "./fixtures/keys.js";
import { makeTempDir, removeDir } from "./fixtures/temp-dir.js";

const treeWrites: { failing: boolean; held: Promise<void> | undefined; reached: () => void } = {
  failing: false,
  held: undefined,
  reached: () => undefined,
};

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    rename: async (from: string, to: string) => {
      if (to.endsWith("/.state/tree")) {
        treeWrites.reached();
        await treeWrites.held;
        if (treeWrites.failing) {
          throw Object.assign(new Error("input/output error"), { code: "EIO" });
        }
      }
      return actual.rename(from, to);
    },
  };
});

const withTempLog = async (test: (root: string) => Promise<void>): Promise<void> => {
  const root = await makeTempDir();
  try {
    await test(root);
  } finally {
    treeWrites.failing = false;
    treeWrites.held = undefined;
    treeWrites.reached = () => undefined;
    await removeDir(root);
  }
};

const oneEntryIntegration = () => {
  const hashes = new Uint8Array(32).fill(1);
  return {
    fromSize: 0n,
    size: 1n,
    rootHash: hashes,
    tiles: [{ level: 0, index: 0n, width: 1, hashes }],
    bundles: [{ index: 0n, width: 1, data: encodeBundle([Uint8Array.of(1)]) }],
  };
};

const checkpointSize = (checkpoint: Uint8Array | undefined): string | undefined =>
  checkpoint === undefined ? undefined : new TextDecoder().decode(checkpoint).split("\n")[1];

describe("reporting a tree size only once it is on disk", () => {
  it("keeps reporting the old size when writing the tree state fails", () =>
    withTempLog(async (root) => {
      const driver = await openPosixDriver({ root });
      treeWrites.failing = true;
      await expect(driver.writeIntegration(oneEntryIntegration())).rejects.toMatchObject({ code: "EIO" });
      expect((await driver.readTreeState()).size).toBe(0n);
      await driver.close();
    }));

  it("doesn't report the new size while the tree state is still being written", () =>
    withTempLog(async (root) => {
      const driver = await openPosixDriver({ root });
      const reached = new Promise<void>((resolve) => {
        treeWrites.reached = resolve;
      });
      const release = { resolve: (): void => undefined };
      treeWrites.held = new Promise<void>((resolve) => {
        release.resolve = resolve;
      });
      const integrating = driver.writeIntegration(oneEntryIntegration());
      await reached;
      expect((await driver.readTreeState()).size).toBe(0n);
      release.resolve();
      await integrating;
      expect((await driver.readTreeState()).size).toBe(1n);
      await driver.close();
    }));

  it("never publishes a size it failed to store, so the log reopens and carries on", () =>
    withTempLog(async (root) => {
      const errors: unknown[] = [];
      const driver = await openPosixDriver({ root });
      const appender = createAppender({
        driver,
        signer: logSigner(),
        batching: { maxSize: 1 },
        checkpointInterval: 10,
        onError: (error) => errors.push(error),
      });
      treeWrites.failing = true;
      await appender.add(new TextEncoder().encode("a"));
      await vi.waitFor(() => expect(errors.length).toBeGreaterThan(0));
      await appender.shutdown();
      expect(checkpointSize(await driver.readCheckpoint())).not.toBe("1");
      await driver.close();

      treeWrites.failing = false;
      const reopened = await openPosixDriver({ root });
      const restarted = createAppender({ driver: reopened, signer: logSigner(), checkpointInterval: 10 });
      expect(checkpointSize(await restarted.awaitPublication(0n))).toBe("1");
      await restarted.shutdown();
      await reopened.close();
    }));
});
