import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { openPosixDriver } from "../src/index.js";
import { makeTempDir, removeDir } from "./fixtures/temp-dir.js";

const claims: { afterClaim: () => Promise<void> } = { afterClaim: async () => undefined };

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    open: async (...args: Parameters<typeof actual.open>) => {
      const handle = await actual.open(...args);
      if (String(args[0]).includes(".takeover-")) {
        await claims.afterClaim();
      }
      return handle;
    },
  };
});

const withTempLog = async (test: (root: string) => Promise<void>): Promise<void> => {
  const root = await makeTempDir();
  try {
    await test(root);
  } finally {
    claims.afterClaim = async () => undefined;
    await removeDir(root);
  }
};

const deadProcess = (): number => {
  const { pid } = spawnSync(process.execPath, ["-e", ""]);
  if (pid === undefined) throw new Error("could not start a process");
  return pid;
};

const lockPath = (root: string): string => join(root, ".state", "lock");

describe("taking over a crashed writer's lock", () => {
  it.each([
    { rival: "a running process", holder: () => `${process.ppid} ${hostname()}`, reason: () => `process ${process.ppid} on ${hostname()} is using it` },
    {
      rival: "a process with the same number on another computer",
      holder: (dead: number) => `${dead} elsewhere.example`,
      reason: (dead: number, root: string) => `process ${dead} on elsewhere.example holds it; remove ${lockPath(root)} if no writer is running there`,
    },
  ])("leaves the lock alone when $rival took it over while this one was claiming it", ({ holder, reason }) =>
    withTempLog(async (root) => {
      const dead = deadProcess();
      await mkdir(join(root, ".state"));
      await writeFile(lockPath(root), `${dead} ${hostname()}\n`);
      const rival = `${holder(dead)}\n`;
      claims.afterClaim = () => writeFile(lockPath(root), rival);
      await expect(openPosixDriver({ root })).rejects.toThrow(`cannot lock log directory ${root}: ${reason(dead, root)}`);
      expect(await readFile(lockPath(root), "utf8")).toBe(rival);
    }));

  it("refuses while a claim on the crashed writer's lock is in place", () =>
    withTempLog(async (root) => {
      const dead = deadProcess();
      await mkdir(join(root, ".state"));
      await writeFile(lockPath(root), `${dead} ${hostname()}\n`);
      await writeFile(`${lockPath(root)}.takeover-${dead}`, "");
      await expect(openPosixDriver({ root })).rejects.toThrow(
        `cannot lock log directory ${root}: another process is taking over the lock left by process ${dead}; remove ${lockPath(root)}.takeover-${dead} if none is`,
      );
    }));
});
