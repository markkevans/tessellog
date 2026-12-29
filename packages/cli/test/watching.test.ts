import { createHash } from "node:crypto";
import { cp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { runCli } from "../src/index.js";
import { logKeys, succeeded, tessellog, UNMET_POLICY, withFolder } from "./run.js";

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

const appendTexts = async (cwd: string, log: string, texts: readonly string[]): Promise<void> => {
  const names = await Promise.all(
    texts.map(async (text, i) => {
      const name = `${log}-${Date.now()}-${i}.txt`;
      await writeFile(join(cwd, name), text);
      return name;
    }),
  );
  for (const name of names) {
    succeeded(await tessellog(["append", "--storage-dir", log, "--private-key", "log.key", name], { cwd }));
  }
};

const monitorOnce = (cwd: string, log: string, extra: readonly string[] = []) =>
  tessellog(["monitor", "--dir", log, "--log-key", "log.pub", "--once", ...extra], { cwd });

describe("monitoring a log", () => {
  it("proves and reports every entry, then exits 0", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await appendTexts(cwd, "my-log", ["a", "b"]);
      const ran = succeeded(await monitorOnce(cwd, "my-log"));
      expect(ran.out).toEqual([`0\t${sha256("a")}`, `1\t${sha256("b")}`]);
    }));

  it("reports only new entries when it remembers where it got to", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await appendTexts(cwd, "my-log", ["a"]);
      succeeded(await monitorOnce(cwd, "my-log", ["--state", "monitor.state"]));
      await appendTexts(cwd, "my-log", ["b"]);
      const ran = succeeded(await monitorOnce(cwd, "my-log", ["--state", "monitor.state"]));
      expect(ran.out).toEqual([`1\t${sha256("b")}`]);
    }));

  it("warns, and still exits 0, when the log serves a checkpoint older than one it already checked", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await appendTexts(cwd, "my-log", ["a"]);
      const first = await readFile(join(cwd, "my-log", "checkpoint"));
      await appendTexts(cwd, "my-log", ["b", "c"]);
      await cp(join(cwd, "my-log"), join(cwd, "frozen-copy"), { recursive: true });
      await writeFile(join(cwd, "frozen-copy", "checkpoint"), first);
      succeeded(await monitorOnce(cwd, "my-log", ["--state", "monitor.state"]));
      const ran = await monitorOnce(cwd, "frozen-copy", ["--state", "monitor.state"]);
      expect([ran.code, ran.out, ran.err]).toEqual([
        0,
        [],
        ["warning: the log served a checkpoint of size 1, older than the size 3 already checked: it may be frozen or rolled back"],
      ]);
    }));

  it("raises the alarm, and exits 1, when the log rewrites the history it saw", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await appendTexts(cwd, "honest-log", ["a"]);
      await appendTexts(cwd, "forked-log", ["x", "y"]);
      succeeded(await monitorOnce(cwd, "honest-log", ["--state", "monitor.state"]));
      const ran = await monitorOnce(cwd, "forked-log", ["--state", "monitor.state"]);
      expect(ran.code).toBe(1);
      expect(ran.err[0]).toMatch(/^ALARM: log is inconsistent with the trusted checkpoint of size 1: /);
    }));

  it("raises the alarm when the checkpoint doesn't meet the witness policy", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await appendTexts(cwd, "my-log", ["a"]);
      await writeFile(join(cwd, "witnesses.policy"), UNMET_POLICY);
      const ran = await monitorOnce(cwd, "my-log", ["--policy", "witnesses.policy"]);
      expect(ran.code).toBe(1);
      expect(ran.err[0]).toMatch(/^ALARM: checkpoint does not satisfy the witness policy/);
    }));

  it("raises the alarm when the log's name isn't the one it was told to expect", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await appendTexts(cwd, "my-log", ["a"]);
      const ran = await monitorOnce(cwd, "my-log", ["--origin", "example.com/other"]);
      expect(ran.code).toBe(1);
      expect(ran.err[0]).toMatch(/^ALARM: .*example\.com\/other/);
    }));

  it("keeps watching, reporting entries as they arrive, until it is stopped", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await appendTexts(cwd, "my-log", ["a"]);
      const controller = new AbortController();
      const out: string[] = [];
      const finished = runCli({
        args: ["monitor", "--dir", "my-log", "--log-key", "log.pub", "--interval-ms", "10"],
        cwd,
        out: (line) => out.push(line),
        err: () => undefined,
        write: () => undefined,
        signal: controller.signal,
      });
      await vi.waitFor(() => expect(out).toHaveLength(1));
      await appendTexts(cwd, "my-log", ["b"]);
      await vi.waitFor(() => expect(out).toEqual([`0\t${sha256("a")}`, `1\t${sha256("b")}`]));
      controller.abort();
      expect(await finished).toBe(0);
    }));

  it("needs exactly one of --url and --dir", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      const ran = await tessellog(["monitor", "--url", "http://127.0.0.1:1/", "--dir", "x", "--log-key", "log.pub"], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toMatch(/^usage: tessellog monitor /);
    }));
});

describe("verifying a file is in a log", () => {
  it("exits 0 when the file is the entry at that position", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await appendTexts(cwd, "my-log", ["a", "b"]);
      await writeFile(join(cwd, "b.txt"), "b");
      const ran = succeeded(
        await tessellog(["verify", "--dir", "my-log", "--log-key", "log.pub", "--index", "1", "b.txt"], { cwd }),
      );
      expect(ran.out).toEqual(["verified: b.txt is entry 1 of example.com/log (checkpoint size 2)"]);
    }));

  it("exits 1 when the file is not the entry at that position", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await appendTexts(cwd, "my-log", ["a", "b"]);
      await writeFile(join(cwd, "b.txt"), "b");
      const ran = await tessellog(["verify", "--dir", "my-log", "--log-key", "log.pub", "--index", "0", "b.txt"], { cwd });
      expect(ran.code).toBe(1);
      expect(ran.err).toEqual(["failed: the entry is not the one at index 0: calculated root does not match expected root"]);
    }));

  it("refuses a log that rewrote the history it trusted before", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await appendTexts(cwd, "honest-log", ["a"]);
      await appendTexts(cwd, "forked-log", ["x", "y"]);
      await writeFile(join(cwd, "a.txt"), "a");
      await writeFile(join(cwd, "x.txt"), "x");
      const args = ["--log-key", "log.pub", "--index", "0", "--state", "trusted"];
      succeeded(await tessellog(["verify", "--dir", "honest-log", ...args, "a.txt"], { cwd }));
      const ran = await tessellog(["verify", "--dir", "forked-log", ...args, "x.txt"], { cwd });
      expect(ran.code).toBe(1);
      expect(ran.err[0]).toMatch(/^failed: log is inconsistent with the trusted checkpoint of size 1: /);
    }));

  it("takes the log's key itself as well as a file holding it", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await appendTexts(cwd, "my-log", ["a"]);
      await writeFile(join(cwd, "a.txt"), "a");
      const key = (await readFile(join(cwd, "log.pub"), "utf8")).trim();
      const ran = await tessellog(["verify", "--dir", "my-log", "--log-key", key, "--index", "0", "a.txt"], { cwd });
      expect(ran.code).toBe(0);
    }));

  it("refuses a position that isn't a whole number", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await writeFile(join(cwd, "a.txt"), "a");
      const ran = await tessellog(["verify", "--dir", "my-log", "--log-key", "log.pub", "--index", "first", "a.txt"], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toBe("cannot run: --index must be a whole number, not first");
    }));

  it("reads a log over HTTP", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await writeFile(join(cwd, "a.txt"), "a");
      const ran = await tessellog(["verify", "--url", "http://127.0.0.1:1/", "--log-key", "log.pub", "--index", "0", "a.txt"], { cwd });
      expect(ran.code).toBe(1);
      expect(ran.err[0]).toMatch(/^failed: cannot read the checkpoint: /);
    }));
});
