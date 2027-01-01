import { cp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { logKeys, succeeded, tessellog, UNMET_POLICY, withFolder } from "./run.js";

const appended = async (cwd: string, log: string, texts: readonly string[]): Promise<void> => {
  for (const [i, text] of texts.entries()) {
    const name = `${log}-${i}.txt`;
    await writeFile(join(cwd, name), text);
    succeeded(await tessellog(["append", "--storage-dir", log, "--private-key", "log.key", name], { cwd }));
  }
};

const fsck = (cwd: string, log: string, extra: readonly string[] = []) =>
  tessellog(["fsck", "--dir", log, "--log-key", "log.pub", ...extra], { cwd });

describe("checking a whole log", () => {
  it("exits 0 when every entry and tile matches the checkpoint", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await appended(cwd, "my-log", ["a", "b", "c"]);
      const ran = succeeded(await fsck(cwd, "my-log"));
      expect(ran.out).toEqual(["checked: all 3 entries of example.com/log and every tile match the checkpoint"]);
    }));

  it("exits 1, naming the tile, when a tile doesn't match the entries", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await appended(cwd, "my-log", ["a", "b"]);
      const tile = join(cwd, "my-log", "tile", "0", "000.p", "2");
      const bytes = await readFile(tile);
      await writeFile(tile, Uint8Array.from(bytes, (byte, i) => (i === 0 ? byte ^ 1 : byte)));
      const ran = await fsck(cwd, "my-log");
      expect(ran.code).toBe(1);
      expect(ran.err).toEqual(["failed: tile tile/0/000.p/2 does not match entry bundle tile/entries/000.p/2"]);
    }));

  it("exits 1 when the checkpoint doesn't meet the witness policy", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await appended(cwd, "my-log", ["a"]);
      await writeFile(join(cwd, "policy.txt"), UNMET_POLICY);
      const ran = await fsck(cwd, "my-log", ["--policy", "policy.txt"]);
      expect(ran.code).toBe(1);
      expect(ran.err[0]).toMatch(/^failed: /);
    }));

  it("refuses a log that rewrote the history it trusted before", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await appended(cwd, "honest-log", ["a"]);
      await cp(join(cwd, "honest-log"), join(cwd, "forked-log"), { recursive: true });
      await appended(cwd, "honest-log", ["b"]);
      await appended(cwd, "forked-log", ["x"]);
      succeeded(await fsck(cwd, "honest-log", ["--state", "trusted"]));
      const ran = await fsck(cwd, "forked-log", ["--state", "trusted"]);
      expect(ran.code).toBe(1);
      expect(ran.err[0]).toMatch(/^failed: log is inconsistent with the trusted checkpoint of size 2: /);
    }));

  it("reads a log over HTTP", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      const ran = await tessellog(["fsck", "--url", "http://127.0.0.1:1/", "--log-key", "log.pub"], { cwd });
      expect(ran.code).toBe(1);
      expect(ran.err[0]).toMatch(/^failed: cannot read the checkpoint: /);
    }));
});
