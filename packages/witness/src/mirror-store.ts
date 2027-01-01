import { entriesPath, tilePath, type BundleAddress, type TileAddress } from "@tessellog/core";
import { equalBytes } from "@tessellog/core/internal";

export interface MirrorStore {
  readPending(origin: string): Promise<Uint8Array | undefined>;
  replacePending(origin: string, checkpoint: Uint8Array, replaces: Uint8Array | undefined): Promise<boolean>;
  readCheckpoint(origin: string): Promise<Uint8Array | undefined>;
  replaceCheckpoint(origin: string, checkpoint: Uint8Array, replaces: Uint8Array | undefined): Promise<boolean>;
  readTile(origin: string, address: TileAddress): Promise<Uint8Array | undefined>;
  writeTile(origin: string, address: TileAddress, hashes: Uint8Array): Promise<void>;
  readEntryBundle(origin: string, address: BundleAddress): Promise<Uint8Array | undefined>;
  writeEntryBundle(origin: string, address: BundleAddress, bundle: Uint8Array): Promise<void>;
}

const sameContent = (stored: Uint8Array | undefined, expected: Uint8Array | undefined): boolean =>
  stored === undefined || expected === undefined ? stored === expected : equalBytes(stored, expected);

export const createMemoryMirrorStore = (): MirrorStore => {
  const files = new Map<string, Uint8Array>();
  const key = (origin: string, path: string): string => `${origin}\n${path}`;
  const read = async (origin: string, path: string): Promise<Uint8Array | undefined> => files.get(key(origin, path));
  const write = async (origin: string, path: string, bytes: Uint8Array): Promise<void> => {
    files.set(key(origin, path), Uint8Array.from(bytes));
  };
  const replace = async (origin: string, path: string, bytes: Uint8Array, replaces: Uint8Array | undefined): Promise<boolean> => {
    if (!sameContent(files.get(key(origin, path)), replaces)) {
      return false;
    }
    await write(origin, path, bytes);
    return true;
  };
  return {
    readPending: (origin) => read(origin, "pending"),
    replacePending: (origin, checkpoint, replaces) => replace(origin, "pending", checkpoint, replaces),
    readCheckpoint: (origin) => read(origin, "checkpoint"),
    replaceCheckpoint: (origin, checkpoint, replaces) => replace(origin, "checkpoint", checkpoint, replaces),
    readTile: (origin, address) => read(origin, tilePath(address)),
    writeTile: (origin, address, hashes) => write(origin, tilePath(address), hashes),
    readEntryBundle: (origin, address) => read(origin, entriesPath(address)),
    writeEntryBundle: (origin, address, bundle) => write(origin, entriesPath(address), bundle),
  };
};
