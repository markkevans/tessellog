import { randomUUID } from "node:crypto";
import { link, mkdir, open, readdir, readFile, rename, rm } from "node:fs/promises";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { sameContent } from "@tessellog/appender";
import { dirname, join } from "node:path";

export const hasCode = (error: unknown, code: string): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === code;

const isNotFound = (error: unknown): boolean => hasCode(error, "ENOENT");

const syncDirectory = async (directory: string): Promise<void> => {
  const handle = await open(directory, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
};

const directoriesUpTo = (directory: string, last: string): readonly string[] =>
  directory === last ? [directory] : [directory, ...directoriesUpTo(dirname(directory), last)];

export const originDirectory = (origin: string): string => bytesToHex(sha256(new TextEncoder().encode(origin)));

export type Serial = <T>(task: () => Promise<T>) => Promise<T>;

export const serialQueue = (): Serial => {
  let queue: Promise<unknown> = Promise.resolve();
  return (task) => {
    const result = queue.then(task);
    queue = result.catch(() => undefined);
    return result;
  };
};

export type LogFiles = {
  readonly read: (relativePath: string) => Promise<Uint8Array | undefined>;
  readonly readExisting: (relativePath: string) => Promise<Uint8Array>;
  readonly write: (relativePath: string, data: Uint8Array) => Promise<void>;
  readonly writeInOrder: (writes: readonly FileWrite[]) => Promise<void>;
  readonly writeOnce: (relativePath: string, data: Uint8Array) => Promise<void>;
  readonly list: (relativeDirectory: string) => Promise<readonly string[]>;
  readonly remove: (relativePath: string) => Promise<void>;
};

export type FileWrite = { readonly path: string; readonly data: Uint8Array };

type Placed = { readonly target: string; readonly temporary: string; readonly directories: readonly string[] };

const placeTemporary = async (root: string, relativePath: string, data: Uint8Array): Promise<Placed> => {
  const target = join(root, relativePath);
  const directory = dirname(target);
  const created = await mkdir(directory, { recursive: true });
  const temporary = `${target}.tmp-${randomUUID()}`;
  const handle = await open(temporary, "w");
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
  return { target, temporary, directories: directoriesUpTo(directory, created === undefined ? directory : dirname(created)) };
};

const commit = async ({ target, temporary, directories }: Placed): Promise<void> => {
  await rename(temporary, target);
  await Promise.all(directories.map(syncDirectory));
};

export const logFiles = (root: string): LogFiles => ({
  read: async (relativePath) => {
    try {
      return new Uint8Array(await readFile(join(root, relativePath)));
    } catch (error) {
      if (isNotFound(error)) {
        return undefined;
      }
      throw error;
    }
  },
  readExisting: async (relativePath) => new Uint8Array(await readFile(join(root, relativePath))),
  write: async (relativePath, data) => commit(await placeTemporary(root, relativePath, data)),
  writeInOrder: async (writes) => {
    const placed = await Promise.all(writes.map(({ path, data }) => placeTemporary(root, path, data)));
    await placed.reduce<Promise<void>>((committed, next) => committed.then(() => commit(next)), Promise.resolve());
  },
  writeOnce: async (relativePath, data) => {
    const { target, temporary, directories } = await placeTemporary(root, relativePath, data);
    try {
      await link(temporary, target).catch(async (error: unknown) => {
        if (!hasCode(error, "EEXIST")) {
          throw error;
        }
        if (!sameContent(new Uint8Array(await readFile(target)), data)) {
          throw new Error(`refusing to replace ${relativePath}, which already holds different content`);
        }
      });
    } finally {
      await rm(temporary, { force: true });
    }
    await Promise.all(directories.map(syncDirectory));
  },
  remove: (relativePath) => rm(join(root, relativePath), { recursive: true, force: true }),
  list: async (relativeDirectory) => {
    try {
      return (await readdir(join(root, relativeDirectory)))
        .filter((name) => !name.includes(".tmp-"))
        .sort();
    } catch (error) {
      if (isNotFound(error)) {
        return [];
      }
      throw error;
    }
  },
});
