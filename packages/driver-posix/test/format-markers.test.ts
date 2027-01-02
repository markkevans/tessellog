import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { openPosixAntispamStore, openPosixDriver, openPosixWitnessStore } from "../src/index.js";
import { openPosixMirrorStore } from "../src/experimental.js";
import { withTempDir } from "./fixtures/temp-dir.js";

const stores = [
  { kind: "log", marker: ".state/format", lock: ".state/lock", open: (root: string) => openPosixDriver({ root }) },
  { kind: "antispam", marker: "format", lock: undefined, open: (root: string) => openPosixAntispamStore({ root }) },
  { kind: "witness", marker: "format", lock: ".state/lock", open: (root: string) => openPosixWitnessStore({ root }) },
  { kind: "mirror", marker: "format", lock: ".state/lock", open: (root: string) => openPosixMirrorStore({ root }) },
] as const;

const closed = async (store: Awaited<ReturnType<(typeof stores)[number]["open"]>>): Promise<void> => {
  await ("close" in store ? store.close() : Promise.resolve());
};

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

const withMarker = async (root: string, path: string, text: string): Promise<void> => {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), text);
};

describe.each(stores)("the POSIX $kind store's format marker", ({ kind, marker, lock, open }) => {
  it("is written when the store is created", () =>
    withTempDir(async (root) => {
      await closed(await open(root));
      expect(await readFile(join(root, marker), "utf8")).toBe(`tessellog ${kind} format 1\n`);
    }));

  it("lets the store open again once written", () =>
    withTempDir(async (root) => {
      await closed(await open(root));
      await closed(await open(root));
      expect(await readFile(join(root, marker), "utf8")).toBe(`tessellog ${kind} format 1\n`);
    }));

  it("refuses a store written in a newer format, and leaves its marker alone", () =>
    withTempDir(async (root) => {
      await withMarker(root, marker, `tessellog ${kind} format 2\n`);
      await expect(open(root)).rejects.toEqual(
        new Error(`${root} is in tessellog ${kind} format 2, written by a newer tessellog: this release reads format 1`),
      );
      expect(await readFile(join(root, marker), "utf8")).toBe(`tessellog ${kind} format 2\n`);
      expect(lock === undefined ? false : await exists(join(root, lock))).toBe(false);
    }));

  it.each(["tessellog log format one\n", `tessellog ${kind} format 1`, "", `tessellog ${kind === "log" ? "witness" : "log"} format 1\n`])(
    "refuses a marker that isn't this kind of store's: %j",
    (text) =>
      withTempDir(async (root) => {
        await withMarker(root, marker, text);
        await expect(open(root)).rejects.toEqual(new Error(`${root} has a format marker that isn't a tessellog ${kind} store's: ${join(root, marker)}`));
      }),
  );
});
