import { spawnSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openPosixDriver } from "../src/index.js";
import { allFiles, makeTempDir, removeDir } from "./fixtures/temp-dir.js";

const withTempLog = async (test: (root: string) => Promise<void>): Promise<void> => {
  const root = await makeTempDir();
  try {
    await test(root);
  } finally {
    await removeDir(root);
  }
};

describe("allowing one writer per log directory", () => {
  it("refuses a second driver while the first is open", () =>
    withTempLog(async (root) => {
      const first = await openPosixDriver({ root });
      await expect(openPosixDriver({ root })).rejects.toThrow(
        `cannot lock log directory ${root}: process ${process.pid} on ${hostname()} is using it`,
      );
      await first.close();
    }));

  it("allows a new driver once the first is closed", () =>
    withTempLog(async (root) => {
      await (await openPosixDriver({ root })).close();
      const reopened = await openPosixDriver({ root });
      await reopened.close();
    }));

  it("removes its lock file when closed", () =>
    withTempLog(async (root) => {
      await (await openPosixDriver({ root })).close();
      expect(await allFiles(root)).not.toContain(".state/lock");
    }));
});

const leaveLock = async (root: string, content: string): Promise<void> => {
  await mkdir(join(root, ".state"), { recursive: true });
  await writeFile(join(root, ".state", "lock"), content);
};

const finishedProcess = (): number => {
  const { pid } = spawnSync(process.execPath, ["-e", ""]);
  if (pid === undefined) throw new Error("could not start a process");
  return pid;
};

describe("recovering from a writer that crashed", () => {
  it("takes over a lock left by a process that is no longer running", () =>
    withTempLog(async (root) => {
      await leaveLock(root, `${finishedProcess()} ${hostname()}\n`);
      const driver = await openPosixDriver({ root });
      expect(await readFile(join(root, ".state", "lock"), "utf8")).toBe(`${process.pid} ${hostname()}\n`);
      await driver.close();
    }));

  it("takes over a lock naming this process when this process doesn't hold it, as after a restart in a container", () =>
    withTempLog(async (root) => {
      await leaveLock(root, `${process.pid} ${hostname()}\n`);
      const driver = await openPosixDriver({ root });
      await driver.close();
    }));

  it("still refuses a second driver in this process while the first holds the lock", () =>
    withTempLog(async (root) => {
      const first = await openPosixDriver({ root });
      await expect(openPosixDriver({ root })).rejects.toThrow(`cannot lock log directory ${root}: process ${process.pid} on ${hostname()} is using it`);
      await first.close();
    }));

  it("refuses a lock held by a running process, even one it can't signal", () =>
    withTempLog(async (root) => {
      await leaveLock(root, `1 ${hostname()}\n`);
      await expect(openPosixDriver({ root })).rejects.toThrow(`cannot lock log directory ${root}: process 1 on ${hostname()} is using it`);
    }));

  it("refuses a lock left by a process on another computer, which it can't check", () =>
    withTempLog(async (root) => {
      await leaveLock(root, "4242 build-server-7\n");
      await expect(openPosixDriver({ root })).rejects.toThrow(
        `cannot lock log directory ${root}: process 4242 on build-server-7 holds it; remove ${root}/.state/lock if no writer is running there`,
      );
    }));

  it.each([
    ["one from an older version", () => "4242\n"],
    ["one with text before the holder", () => `x${finishedProcess()} ${hostname()}\n`],
    ["one with text after the holder", () => `${finishedProcess()} ${hostname()}\nmore`],
  ])("refuses a lock it can't read, such as %s", (_, contents) =>
    withTempLog(async (root) => {
      await leaveLock(root, contents());
      const refused = openPosixDriver({ root });
      await expect(refused).rejects.toThrow(`cannot lock log directory ${root}: remove ${root}/.state/lock if no writer is running`);
      await expect(refused).rejects.toMatchObject({ cause: { code: "EEXIST" } });
    }));
});

describe("refusing a damaged lock", () => {
  it("refuses a lock path it can't read as a file", () =>
    withTempLog(async (root) => {
      await mkdir(join(root, ".state", "lock"), { recursive: true });
      await expect(openPosixDriver({ root })).rejects.toThrow(
        `cannot lock log directory ${root}: remove ${root}/.state/lock if no writer is running`,
      );
    }));
});

describe("releasing the lock when opening fails", () => {
  it("can open the directory once corrupt state is repaired", () =>
    withTempLog(async (root) => {
      await mkdir(join(root, ".state"), { recursive: true });
      await writeFile(join(root, ".state", "tree"), "not a tree state\n");
      await expect(openPosixDriver({ root })).rejects.toThrow(/corrupt tree state/);
      await rm(join(root, ".state", "tree"));
      const repaired = await openPosixDriver({ root });
      await repaired.close();
    }));
});
