import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createLogClient } from "@tessellog/client";
import { createFileFetcher } from "@tessellog/client/node";
import { verifierFromKey } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { logKeys, succeeded, tessellog, withFolder } from "./run.js";

const files = async (cwd: string, contents: Readonly<Record<string, string>>): Promise<void> => {
  await Promise.all(Object.entries(contents).map(([name, text]) => writeFile(join(cwd, name), text)));
};

const verifiedIn = async (cwd: string, name: string, index: bigint) => {
  const client = createLogClient({
    fetcher: createFileFetcher({ root: join(cwd, "my-log") }),
    logVerifier: verifierFromKey(await readFile(join(cwd, "log.pub"), "utf8")),
  });
  return client.verifyEntry({ entry: new Uint8Array(await readFile(join(cwd, name))), index });
};

describe("adding files to a log kept in a folder", () => {
  it("gives each file a position in the order given, and publishes a checkpoint that proves them", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await files(cwd, { "a.txt": "first\n", "b.txt": "second\n" });
      const ran = succeeded(
        await tessellog(["append", "--storage-dir", "my-log", "--private-key", "log.key", "a.txt", "b.txt"], { cwd }),
      );
      expect(ran.out).toEqual(["a.txt: 0", "b.txt: 1"]);
      expect((await verifiedIn(cwd, "b.txt", 1n)).ok).toBe(true);
    }));

  it("adds a file named like a help flag when it comes after --", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await files(cwd, { "-h": "first\n", "--help": "second\n" });
      const ran = succeeded(
        await tessellog(["append", "--storage-dir", "my-log", "--private-key", "log.key", "--", "-h", "--help"], { cwd }),
      );
      expect(ran.out).toEqual(["-h: 0", "--help: 1"]);
    }));

  it("carries on the same log on a later run", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await files(cwd, { "a.txt": "first\n", "b.txt": "second\n" });
      succeeded(await tessellog(["append", "--storage-dir", "my-log", "--private-key", "log.key", "a.txt"], { cwd }));
      const ran = succeeded(
        await tessellog(["append", "--storage-dir", "my-log", "--private-key", "log.key", "b.txt"], { cwd }),
      );
      expect(ran.out).toEqual(["b.txt: 1"]);
      expect((await verifiedIn(cwd, "a.txt", 0n)).ok).toBe(true);
    }));

  it("refuses a private key it can't use, without printing the key", () =>
    withFolder(async (cwd) => {
      await files(cwd, { "bad.key": "PRIVATE+KEY+example.com/log+1234abcd+secret!\n", "a.txt": "first\n" });
      const ran = await tessellog(["append", "--storage-dir", "my-log", "--private-key", "bad.key", "a.txt"], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err).toEqual([`cannot run: invalid signer key in ${join(cwd, "bad.key")}: malformed signer key`]);
    }));

  it("refuses a witness policy it can't read", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await files(cwd, { "bad.policy": "quorum nobody\n", "a.txt": "first\n" });
      const ran = await tessellog(
        ["append", "--storage-dir", "my-log", "--private-key", "log.key", "--witness-policy", "bad.policy", "a.txt"],
        { cwd },
      );
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toBe(
        `cannot run: invalid witness policy in ${join(cwd, "bad.policy")}: quorum refers to undefined name "nobody"`,
      );
    }));

  it("publishes the files it added before one that was too large, and lets the next run use the log", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      await files(cwd, { "a.txt": "first\n", "big.bin": "x".repeat(65_536) });
      const ran = await tessellog(["append", "--storage-dir", "my-log", "--private-key", "log.key", "a.txt", "big.bin"], { cwd });
      expect([ran.code, ran.err]).toEqual([3, ["cannot run: entry of 65536 bytes exceeds the 65535-byte limit"]]);
      expect((await verifiedIn(cwd, "a.txt", 0n)).ok).toBe(true);
    }));

  it("needs at least one file", () =>
    withFolder(async (cwd) => {
      await logKeys(cwd);
      const ran = await tessellog(["append", "--storage-dir", "my-log", "--private-key", "log.key"], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toMatch(/^usage: tessellog append /);
    }));
});
