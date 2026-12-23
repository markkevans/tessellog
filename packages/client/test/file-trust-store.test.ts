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

describe("remembering a trusted checkpoint in a file", () => {
  it("trusts nothing before its first save", () =>
    withFolder(async (folder) => {
      expect(await createFileCheckpointStore({ path: join(folder, "trusted") }).load()).toBeUndefined();
    }));

  it("remembers a saved checkpoint after a restart", () =>
    withFolder(async (folder) => {
      const path = join(folder, "trusted");
      const checkpoint = await aCheckpoint(7);
      await createFileCheckpointStore({ path }).save(checkpoint);
      expect(await createFileCheckpointStore({ path }).load()).toEqual(checkpoint);
    }));

  it("writes the checkpoint in its standard text form and leaves no temporary files", () =>
    withFolder(async (folder) => {
      const path = join(folder, "trusted");
      const checkpoint = await aCheckpoint(7);
      await createFileCheckpointStore({ path }).save(checkpoint);
      expect(await readFile(path, "utf8")).toBe(formatCheckpoint(checkpoint));
      expect(await readdir(folder)).toEqual(["trusted"]);
    }));

  it("refuses a file that does not hold a checkpoint, rather than trusting nothing", () =>
    withFolder(async (folder) => {
      const path = join(folder, "trusted");
      await writeFile(path, "not a checkpoint\n");
      await expect(createFileCheckpointStore({ path }).load()).rejects.toThrow(`${path} does not hold a checkpoint`);
    }));

  it("refuses a path it cannot read, rather than trusting nothing", () =>
    withFolder(async (folder) => {
      const path = join(folder, "trusted");
      await mkdir(path);
      await expect(createFileCheckpointStore({ path }).load()).rejects.toThrow(/EISDIR/);
    }));
});
