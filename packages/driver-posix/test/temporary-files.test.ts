import type { FileHandle } from "node:fs/promises";
import type { LogDriver } from "@tessellog/appender/driver";
import { describe, expect, it, vi } from "vitest";
import { openPosixDriver } from "../src/index.js";
import { oneTileIntegration } from "./fixtures/integrations.js";
import { allFiles, withTempDir } from "./fixtures/temp-dir.js";

type Faults = { failWriteTo: string | undefined; failRenameTo: string | undefined };

const faults: Faults = { failWriteTo: undefined, failRenameTo: undefined };

const ioError = (code: string): Error => Object.assign(new Error(`injected ${code}`), { code });

const failingWrites = (handle: FileHandle, path: string): FileHandle =>
  faults.failWriteTo !== undefined && path.includes(faults.failWriteTo)
    ? Object.assign(handle, { writeFile: async () => Promise.reject(ioError("ENOSPC")) })
    : handle;

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    open: async (...args: Parameters<typeof actual.open>) => failingWrites(await actual.open(...args), String(args[0])),
    rename: async (from: string, to: string) => {
      if (faults.failRenameTo !== undefined && to.endsWith(faults.failRenameTo)) {
        throw ioError("EIO");
      }
      return actual.rename(from, to);
    },
  };
});

const withFailingDriver = (injected: Partial<Faults>, test: (driver: LogDriver, root: string) => Promise<void>): Promise<void> =>
  withTempDir(async (root) => {
    const driver = await openPosixDriver({ root });
    Object.assign(faults, injected);
    try {
      await test(driver, root);
    } finally {
      faults.failWriteTo = undefined;
      faults.failRenameTo = undefined;
      await driver.close();
    }
  });

const temporaryFiles = async (root: string): Promise<readonly string[]> =>
  (await allFiles(root)).filter((path) => path.includes(".tmp-"));

describe("leaving no temporary files behind when a write fails", () => {
  it("removes a tile's temporary file when writing it fails", () =>
    withFailingDriver({ failWriteTo: "/tile/0/000" }, async (driver, root) => {
      await expect(driver.writeIntegration(oneTileIntegration())).rejects.toMatchObject({ code: "ENOSPC" });
      expect(await temporaryFiles(root)).toEqual([]);
    }));

  it("removes the checkpoint's temporary file when renaming it into place fails", () =>
    withFailingDriver({ failRenameTo: "/checkpoint" }, async (driver, root) => {
      await expect(driver.writeCheckpoint(new TextEncoder().encode("checkpoint\n"), undefined)).rejects.toMatchObject({
        code: "EIO",
      });
      expect(await temporaryFiles(root)).toEqual([]);
    }));

  it("removes every temporary file of a sequenced batch when writing one of them fails", () =>
    withFailingDriver({ failWriteTo: "/.state/sequenced/" }, async (driver, root) => {
      await expect(driver.sequence([Uint8Array.of(1)])).rejects.toMatchObject({ code: "ENOSPC" });
      expect(await temporaryFiles(root)).toEqual([]);
    }));

  it("removes the rest of a sequenced batch's temporary files when a rename part-way through fails", () =>
    withFailingDriver({ failRenameTo: "/.state/sequenced/00000000000000000000" }, async (driver, root) => {
      await expect(driver.sequence([Uint8Array.of(1)])).rejects.toMatchObject({ code: "EIO" });
      expect(await temporaryFiles(root)).toEqual([]);
    }));
});
