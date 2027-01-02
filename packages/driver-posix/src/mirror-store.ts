import { mkdir } from "node:fs/promises";
import { sameContent } from "@tessellog/appender/internal";
import { entriesPath, tilePath } from "@tessellog/core";
import type { MirrorStore } from "@tessellog/witness/experimental";
import { logFiles, originDirectory, serialQueue } from "./files.js";
import { lockDirectory } from "./lock.js";
import { requirePosixFormat } from "./format.js";

export type PosixMirrorStore = MirrorStore & {
  readonly close: () => Promise<void>;
};

const originPath = (origin: string, path: string): string => `${originDirectory(origin)}/${path}`;

export const openPosixMirrorStore = async ({ root }: { readonly root: string }): Promise<PosixMirrorStore> => {
  await mkdir(root, { recursive: true });
  const lock = await lockDirectory(root, { directory: "mirror directory", holder: "POSIX mirror store" });
  const files = logFiles(root);
  await requirePosixFormat(files, { root, kind: "mirror", path: "format", lock });
  const serially = serialQueue();
  const read = (origin: string, path: string): Promise<Uint8Array | undefined> => files.read(originPath(origin, path));
  const write = lock.whileHeld((origin: string, path: string, bytes: Uint8Array): Promise<void> =>
    files.write(originPath(origin, path), bytes),
  );
  const replace = lock.whileHeld((origin: string, path: string, bytes: Uint8Array, replaces: Uint8Array | undefined) =>
    serially(async () => {
      if (!sameContent(await read(origin, path), replaces)) {
        return false;
      }
      await write(origin, path, bytes);
      return true;
    }),
  );
  return {
    readPending: (origin) => read(origin, "pending"),
    replacePending: (origin, checkpoint, replaces) => replace(origin, "pending", checkpoint, replaces),
    readCheckpoint: (origin) => read(origin, "checkpoint"),
    replaceCheckpoint: (origin, checkpoint, replaces) => replace(origin, "checkpoint", checkpoint, replaces),
    readTile: (origin, address) => read(origin, tilePath(address)),
    writeTile: (origin, address, hashes) => write(origin, tilePath(address), hashes),
    readEntryBundle: (origin, address) => read(origin, entriesPath(address)),
    writeEntryBundle: (origin, address, bundle) => write(origin, entriesPath(address), bundle),
    close: lock.release,
  };
};
