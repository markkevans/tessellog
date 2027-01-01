import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { decodeBase64 } from "@tessellog/core";
import { describe, expect, it, vi } from "vitest";
import { runCli } from "../src/run.js";
import { logKeys, started, succeeded, tessellog, withFolder } from "./run.js";

const base64Bytes = (text: string): Uint8Array => {
  const decoded = decodeBase64(text);
  if (!decoded.ok) {
    throw new Error(decoded.error);
  }
  return decoded.value;
};

const LOG = ["--storage-dir", "my-log"];
const KEY = ["--private-key", "log.key"];

describe("refusing a command that lacks one thing it needs", () => {
  it.each([
    ["keygen without --name", ["keygen", "--out", "k"]],
    ["keygen without --out", ["keygen", "--name", "example.com/log"]],
    ["append without --storage-dir", ["append", ...KEY, "a.txt"]],
    ["append without --private-key", ["append", ...LOG, "a.txt"]],
    ["serve without --storage-dir", ["serve", ...KEY]],
    ["serve without --private-key", ["serve", ...LOG]],
    ["witness without --storage-dir", ["witness", "--cosigner-key", "log.key", "--log", "log.pub"]],
    ["witness without --cosigner-key", ["witness", "--storage-dir", "w", "--log", "log.pub"]],
    ["witness without --log", ["witness", "--storage-dir", "w", "--cosigner-key", "log.key"]],
    ["monitor without a log", ["monitor", "--log-key", "log.pub"]],
    ["monitor without --log-key", ["monitor", "--dir", "my-log"]],
    ["verify without a log", ["verify", "--log-key", "log.pub", "--index", "0", "a.txt"]],
    ["verify without --log-key", ["verify", "--dir", "my-log", "--index", "0", "a.txt"]],
    ["verify without --index", ["verify", "--dir", "my-log", "--log-key", "log.pub", "a.txt"]],
    ["verify without a file", ["verify", "--dir", "my-log", "--log-key", "log.pub", "--index", "0"]],
    ["fsck without a log", ["fsck", "--log-key", "log.pub"]],
    ["fsck without --log-key", ["fsck", "--dir", "my-log"]],
    ["proof make without --log-key", ["proof", "make", "--dir", "my-log", "--index", "0"]],
    ["audit without an evidence file", ["audit", "--log-key", "log.pub", "--actor-key", "log.pub"]],
    ["audit without --log-key", ["audit", "e.json", "--actor-key", "log.pub"]],
    ["audit without --actor-key", ["audit", "e.json", "--log-key", "log.pub"]],
  ])("%s", (_, args) =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      const ran = await tessellog(args, { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toMatch(new RegExp(`^usage: tessellog ${args[0]} `));
    }));

  it("an unknown proof action, even with a proof file", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      const ran = await tessellog(["proof", "frobnicate", "b.proof", "--log-key", "log.pub", "--entry", "log.pub"], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toMatch(/^usage: tessellog proof /);
    }));
});

describe("refusing numbers that aren't whole numbers", () => {
  it.each([
    ["serve --port", ["serve", ...LOG, ...KEY, "--port", "x80"], "--port must be a whole number, not x80"],
    ["serve --checkpoint-interval-ms", ["serve", ...LOG, ...KEY, "--checkpoint-interval-ms", "10s"], "--checkpoint-interval-ms must be a whole number, not 10s"],
    ["witness --port", ["witness", "--storage-dir", "w", "--cosigner-key", "log.key", "--log", "log.pub", "--port", "2025!"], "--port must be a whole number, not 2025!"],
    ["monitor --interval-ms", ["monitor", "--dir", "my-log", "--log-key", "log.pub", "--interval-ms", "1x"], "--interval-ms must be a whole number, not 1x"],
    ["proof make --index", ["proof", "make", "--dir", "my-log", "--log-key", "log.pub", "--index", "x1"], "--index must be a whole number, not x1"],
    ["monitor --interval-ms beyond a timer's range", ["monitor", "--dir", "my-log", "--log-key", "log.pub", "--interval-ms", "2147483648"], "--interval-ms must be at most 2147483647, not 2147483648"],
    ["serve --checkpoint-interval-ms beyond a timer's range", ["serve", ...LOG, ...KEY, "--checkpoint-interval-ms", "3000000000"], "--checkpoint-interval-ms must be at most 2147483647, not 3000000000"],
  ])("%s", (_, args, message) =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      const ran = await tessellog(args, { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err).toEqual([`cannot run: ${message}`]);
    }));

  it.each(["0".repeat(65), "0".repeat(66), "A".repeat(64), `x${"0".repeat(64)}`])("refuses a leaf hash that isn't exactly 64 hex digits: %s", (hash) =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await writeFile(join(cwd, "b.proof"), "not used");
      const ran = await tessellog(["proof", "verify", "b.proof", "--log-key", "log.pub", "--leaf-hash", hash], { cwd });
      expect(ran.err).toEqual(["cannot verify: a leaf hash must be 64 hex digits"]);
    }));
});

describe("details of what commands print and write", () => {
  it("keygen says where the private key is and how a policy names a witness", () =>
    withFolder(async (cwd) => {
      const ran = succeeded(await tessellog(["keygen", "--name", "example.com/log", "--out", "log"], { cwd }));
      expect(ran.out[0]).toBe(`private key:   ${join(cwd, "log.key")} (keep it secret)`);
      expect(ran.out[3]).toBe(`               (use this key in a policy's "witness" line)`);
    }));

  it("keygen --mldsa makes an ML-DSA-44 key, not an Ed25519 one", () =>
    withFolder(async (cwd) => {
      succeeded(await tessellog(["keygen", "--name", "witness.example", "--out", "w", "--mldsa"], { cwd }));
      const material = base64Bytes((await readFile(join(cwd, "w.pub"), "utf8")).trim().split("+").slice(2).join("+"));
      expect(material?.[0]).toBe(0x06);
    }));

  it("keygen never overwrites an existing public key either", () =>
    withFolder(async (cwd) => {
      await writeFile(join(cwd, "log.pub"), "precious\n");
      const ran = await tessellog(["keygen", "--name", "example.com/log", "--out", "log"], { cwd });
      expect(ran.code).toBe(3);
      expect(await readFile(join(cwd, "log.pub"), "utf8")).toBe("precious\n");
      expect((await readdir(cwd)).sort()).toEqual(["log.pub"]);
    }));

  it("keygen reports exactly why a name can't be a key name", () =>
    withFolder(async (cwd) => {
      const ran = await tessellog(["keygen", "--name", "has space", "--out", "log"], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err).toEqual(['cannot run: invalid key name "has space"']);
    }));

  it("-h asks for help, like --help", () =>
    withFolder(async (cwd) => {
      const ran = await tessellog(["-h"], { cwd });
      expect(ran.code).toBe(0);
      expect(ran.out.join("\n")).toMatch(/^usage: tessellog <command>/);
    }));

  it("a witness names every log it witnesses", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      succeeded(await tessellog(["keygen", "--name", "example.com/other", "--out", "other"], { cwd }));
      const running = await started(
        ["witness", "--storage-dir", "w", "--cosigner-key", "log.key", "--log", "log.pub", "--log", "other.pub", "--port", "0"],
        { cwd },
      );
      try {
        expect(running.out[0]).toBe(`example.com/log is witnessing example.com/log, example.com/other at ${running.url}`);
      } finally {
        await running.stop();
      }
    }));
});

describe("waiting between polls", () => {
  it("waits the whole interval between polls, and stops at once when asked", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await writeFile(join(cwd, "a.txt"), "a");
      succeeded(await tessellog(["append", ...LOG, ...KEY, "a.txt"], { cwd }));
      const controller = new AbortController();
      const out: string[] = [];
      const finished = runCli({
        args: ["monitor", "--dir", "my-log", "--log-key", "log.pub", "--interval-ms", "60000"],
        cwd,
        out: (line) => out.push(line),
        err: () => undefined,
        write: () => undefined,
        signal: controller.signal,
      });
      await vi.waitFor(() => expect(out).toHaveLength(1));
      await writeFile(join(cwd, "b.txt"), "b");
      succeeded(await tessellog(["append", ...LOG, ...KEY, "b.txt"], { cwd }));
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(out).toHaveLength(1);
      const stopped = Date.now();
      controller.abort();
      expect(await finished).toBe(0);
      expect(Date.now() - stopped).toBeLessThan(2_000);
    }));
});
