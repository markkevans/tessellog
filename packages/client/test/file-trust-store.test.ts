import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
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
      await createFileCheckpointStore({ path }).save(SIGNED);
      expect(await createFileCheckpointStore({ path }).load()).toBe(SIGNED);
    }));

  it("writes exactly what it is given and leaves no temporary files", () =>
    withFolder(async (folder) => {
      const path = join(folder, "trusted");
      await createFileCheckpointStore({ path }).save(SIGNED);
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

describe("carrying on from a file written by an older version", () => {
  it("trusts a checkpoint saved without its signatures, then saves the signed one", () =>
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
