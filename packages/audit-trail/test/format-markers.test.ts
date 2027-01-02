import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createMemoryObjectStore } from "@tessellog/driver-object-store";
import { describe, expect, it } from "vitest";
import { createObjectEvidenceStore, type EvidenceObjects, type EvidenceStore } from "../src/index.js";
import { createFileEvidenceStore } from "../src/node.js";
import { anEvent, withRoot } from "./fixtures/stores.js";

type Marked = {
  readonly store: () => Promise<EvidenceStore>;
  readonly marker: () => Promise<string | undefined>;
  readonly mark: (text: string) => Promise<void>;
  readonly unmark: () => Promise<void>;
  readonly where: string;
  readonly path: string;
};

const withFileStore = (test: (marked: Marked) => Promise<void>): Promise<void> =>
  withRoot((root) =>
    test({
      store: () => createFileEvidenceStore({ root }),
      marker: () => readFile(join(root, ".format"), "utf8").catch(() => undefined),
      mark: async (text) => {
        await mkdir(root, { recursive: true });
        await writeFile(join(root, ".format"), text);
      },
      unmark: () => rm(join(root, ".format")),
      where: root,
      path: join(root, ".format"),
    }),
  );

const withObjectStore = (test: (marked: Marked) => Promise<void>): Promise<void> => {
  const objects: EvidenceObjects = createMemoryObjectStore();
  return test({
    store: () => createObjectEvidenceStore({ objects, prefix: "evidence/" }),
    marker: async () => {
      const data = await objects.get("evidence/.format");
      return data === undefined ? undefined : new TextDecoder().decode(data);
    },
    mark: (text) => objects.put("evidence/.format", new TextEncoder().encode(text)),
    unmark: () => objects.deleteMany(["evidence/.format"]),
    where: 'the evidence objects under "evidence/"',
    path: "evidence/.format",
  });
};

describe.each([
  ["file", withFileStore],
  ["object", withObjectStore],
] as const)("the %s evidence store's format marker", (_, withStore) => {
  it("is written when the store is created", () =>
    withStore(async ({ store, marker }) => {
      await store();
      expect(await marker()).toBe("tessellog evidence format 1\n");
    }));

  it("lets the store open again, and keeps what it holds", () =>
    withStore(async ({ store, marker }) => {
      await (await store()).save("s-1", anEvent(0));
      expect(await (await store()).read("s-1")).toEqual([anEvent(0)]);
      expect(await marker()).toBe("tessellog evidence format 1\n");
    }));

  it("marks a store that holds evidence but predates markers as format 1", () =>
    withStore(async ({ store, marker, unmark }) => {
      await (await store()).save("s-1", anEvent(0));
      await unmark();
      expect(await (await store()).read("s-1")).toEqual([anEvent(0)]);
      expect(await marker()).toBe("tessellog evidence format 1\n");
    }));

  it("refuses a store written in a newer format, and leaves its marker alone", () =>
    withStore(async ({ store, marker, mark, where }) => {
      await mark("tessellog evidence format 2\n");
      await expect(store()).rejects.toEqual(
        new Error(`${where} is in tessellog evidence format 2, written by a newer tessellog: this release reads format 1`),
      );
      expect(await marker()).toBe("tessellog evidence format 2\n");
    }));

  it.each(["tessellog evidence format one\n", "tessellog evidence format 1", "", "tessellog log format 1\n"])(
    "refuses a marker that isn't an evidence store's: %j",
    (text) =>
      withStore(async ({ store, mark, where, path }) => {
        await mark(text);
        await expect(store()).rejects.toEqual(new Error(`${where} has a format marker that isn't a tessellog evidence store's: ${path}`));
      }),
  );

  it("keeps a session called format apart from its marker", () =>
    withStore(async ({ store, marker }) => {
      await (await store()).save("format", anEvent(0));
      expect(await (await store()).read("format")).toEqual([anEvent(0)]);
      expect(await marker()).toBe("tessellog evidence format 1\n");
    }));
});
