import { mkdir, mkdtemp, readdir, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatCheckpoint, type Checkpoint } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { createFileCheckpointStore } from "../src/node.js";
import { clientFor } from "./fixtures/client.js";
import { latestCheckpointOf } from "./fixtures/opened.js";
import { entriesFor, servedLog } from "./fixtures/served-log.js";

const withFolder = async (test: (folder: string) => Promise<void>): Promise<void> => {
  const folder = await mkdtemp(join(tmpdir(), "tessellog-trust-"));
  try {
    await test(folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
};

const aCheckpoint = async (size: number): Promise<Checkpoint> =>
  latestCheckpointOf(clientFor((await servedLog(entriesFor(size))).files));

const SIGNED = "example.com/log\n7\nAAAA\n\n\u2014 example.com/log abcd\n";

describe("remembering a trusted checkpoint in a file", () => {
  it("trusts nothing before its first save", () =>
    withFolder(async (folder) => {
      expect(await createFileCheckpointStore({ path: join(folder, "trusted") }).load()).toBeUndefined();
    }));

  it("remembers a saved signed checkpoint after a restart", () =>
    withFolder(async (folder) => {
      const path = join(folder, "trusted");
      expect(await createFileCheckpointStore({ path }).save(SIGNED, undefined)).toBe(true);
      expect(await createFileCheckpointStore({ path }).load()).toBe(SIGNED);
    }));

  it("writes exactly what it is given and leaves no temporary files", () =>
    withFolder(async (folder) => {
      const path = join(folder, "trusted");
      expect(await createFileCheckpointStore({ path }).save(SIGNED, undefined)).toBe(true);
      expect(await readFile(path, "utf8")).toBe(SIGNED);
      expect(await readdir(folder)).toEqual(["trusted"]);
    }));

  it("refuses a path it cannot read, rather than trusting nothing", () =>
    withFolder(async (folder) => {
      const path = join(folder, "trusted");
      await mkdir(path);
      await expect(createFileCheckpointStore({ path }).load()).rejects.toThrow(/EISDIR/);
    }));
});

describe("carrying on from a stored checkpoint without signatures", () => {
  it("trusts a stored checkpoint without signatures, then saves the signed one", () =>
    withFolder(async (folder) => {
      const path = join(folder, "trusted");
      const older = await aCheckpoint(5);
      await writeFile(path, formatCheckpoint(older));
      const { files } = await servedLog(entriesFor(9));
      const latest = await clientFor(files, { trustStore: createFileCheckpointStore({ path }) }).latestCheckpoint();
      expect(latest.ok && latest.value.checkpoint.size).toBe(9n);
      expect(await readFile(path, "utf8")).toBe(new TextDecoder().decode(files.get("checkpoint")));
    }));
});

describe("saving to a file only over what was loaded", () => {
  const OTHER = "example.com/log\n8\nAAAA\n\n\u2014 example.com/log efgh\n";

  it("refuses to save over a checkpoint other than the one it was told it replaces", () =>
    withFolder(async (folder) => {
      const path = join(folder, "trusted");
      const store = createFileCheckpointStore({ path });
      await store.save(SIGNED, undefined);
      expect(await store.save(OTHER, undefined)).toBe(false);
      expect(await store.save(OTHER, "something else")).toBe(false);
      expect(await store.load()).toBe(SIGNED);
      expect(await store.save(OTHER, SIGNED)).toBe(true);
      expect(await store.load()).toBe(OTHER);
    }));

  it("lets only one of two concurrent saves over the same checkpoint succeed", () =>
    withFolder(async (folder) => {
      const path = join(folder, "trusted");
      await createFileCheckpointStore({ path }).save(SIGNED, undefined);
      const saved = await Promise.all([
        createFileCheckpointStore({ path }).save(OTHER, SIGNED),
        createFileCheckpointStore({ path }).save("example.com/log\n9\nAAAA\n\n", SIGNED),
      ]);
      expect([...saved].sort()).toEqual([false, true]);
      expect(await readdir(folder)).toEqual(["trusted"]);
    }));

  it("takes over a lock left behind by a crash", () =>
    withFolder(async (folder) => {
      const path = join(folder, "trusted");
      await writeFile(`${path}.lock`, "");
      const longAgo = new Date(Date.now() - 60_000);
      await utimes(`${path}.lock`, longAgo, longAgo);
      expect(await createFileCheckpointStore({ path }).save(SIGNED, undefined)).toBe(true);
    }));

  it("waits, rather than taking over, while another process is claiming a crashed lock", () =>
    withFolder(async (folder) => {
      const path = join(folder, "trusted");
      await writeFile(`${path}.lock`, "");
      await writeFile(`${path}.lock.takeover`, "");
      const longAgo = new Date(Date.now() - 60_000);
      await utimes(`${path}.lock`, longAgo, longAgo);
      const started = performance.now();
      await expect(createFileCheckpointStore({ path }).save(SIGNED, undefined)).rejects.toEqual(
        new Error(`the trust store ${path} is locked by another process: remove ${path}.lock if none is running`),
      );
      expect(performance.now() - started).toBeGreaterThan(500);
    }));

  it("says why it can't lock a store whose folder doesn't exist, rather than blaming another process", () =>
    withFolder(async (folder) => {
      const path = join(folder, "missing", "trusted");
      await expect(createFileCheckpointStore({ path }).save(SIGNED, undefined)).rejects.toEqual(
        new Error(`cannot lock the trust store ${path}: ENOENT: no such file or directory, open '${path}.lock'`),
      );
    }));

  it("gives up on a lock another process is holding", () =>
    withFolder(async (folder) => {
      const path = join(folder, "trusted");
      await writeFile(`${path}.lock`, "");
      await expect(createFileCheckpointStore({ path }).save(SIGNED, undefined)).rejects.toEqual(
        new Error(`the trust store ${path} is locked by another process: remove ${path}.lock if none is running`),
      );
    }));

  it("treats a lock it can't inspect as held", () =>
    withFolder(async (folder) => {
      const path = join(folder, "trusted");
      await symlink(join(folder, "nowhere"), `${path}.lock`);
      await expect(createFileCheckpointStore({ path }).save(SIGNED, undefined)).rejects.toEqual(
        new Error(`the trust store ${path} is locked by another process: remove ${path}.lock if none is running`),
      );
    }));
});
