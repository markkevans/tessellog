import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { openPosixDriver } from "../src/index.js";
import { makeTempDir, removeDir } from "./fixtures/temp-dir.js";

const calls: string[] = [];

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    open: async (path: string, flags?: string) => {
      const handle = await actual.open(path, flags);
      return new Proxy(handle, {
        get: (target, property) => {
          if (property === "sync") {
            return async () => {
              calls.push(`sync ${path}`);
              return target.sync();
            };
          }
          const value: unknown = Reflect.get(target, property);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    },
    rename: async (from: string, to: string) => {
      calls.push(`rename ${to}`);
      return actual.rename(from, to);
    },
  };
});

const withTempLog = async (test: (root: string) => Promise<void>): Promise<void> => {
  const root = await makeTempDir();
  try {
    await test(root);
  } finally {
    await removeDir(root);
  }
};

const after = (call: string): readonly string[] => calls.slice(calls.lastIndexOf(call) + 1);

describe("making POSIX writes survive a power cut", () => {
  it("syncs the directory after renaming the checkpoint into place, before the write is acknowledged", () =>
    withTempLog(async (root) => {
      const driver = await openPosixDriver({ root });
      await driver.writeCheckpoint(new TextEncoder().encode("checkpoint\n"), undefined);
      expect(after(`rename ${join(root, "checkpoint")}`)).toContain(`sync ${root}`);
      await driver.close();
    }));

  it("syncs a sequenced batch's directory, and the parent of the directory it created, before add resolves", () =>
    withTempLog(async (root) => {
      const driver = await openPosixDriver({ root });
      const index = await driver.sequence([new TextEncoder().encode("entry")]);
      const batch = join(root, ".state", "sequenced", index.toString().padStart(20, "0"));
      expect(after(`rename ${batch}`)).toEqual(
        expect.arrayContaining([`sync ${join(root, ".state", "sequenced")}`, `sync ${join(root, ".state")}`]),
      );
      await driver.close();
    }));

  it("syncs the directory of each tile it writes", () =>
    withTempLog(async (root) => {
      const driver = await openPosixDriver({ root });
      await driver.writeIntegration({
        fromSize: 0n,
        size: 1n,
        rootHash: new Uint8Array(32),
        tiles: [{ level: 0, index: 0n, width: 1, hashes: new Uint8Array(32) }],
        bundles: [],
      });
      expect(after(`rename ${join(root, "tile", "0", "000.p", "1")}`)).toContain(`sync ${join(root, "tile", "0", "000.p")}`);
      await driver.close();
    }));
});
