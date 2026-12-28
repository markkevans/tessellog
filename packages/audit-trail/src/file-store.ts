import { randomUUID } from "node:crypto";
import { link, mkdir, open, readdir, readFile, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { EvidenceStore } from "./store.js";
import {
  checkedSession,
  decodePendingEvent,
  decodeStoredEvent,
  encodePendingEvent,
  encodeStoredEvent,
  eventName,
  PENDING_NAME,
} from "./stored-event.js";

const isNotFound = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";

const TEMPORARY = ".tmp-";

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

const writeDurably = async (path: string, text: string, place: (temporary: string, path: string) => Promise<void>): Promise<void> => {
  const directory = dirname(path);
  const created = await mkdir(directory, { recursive: true });
  const temporary = `${path}${TEMPORARY}${randomUUID()}`;
  const handle = await open(temporary, "wx");
  try {
    await handle.writeFile(text);
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await place(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
  await Promise.all(directoriesUpTo(directory, created === undefined ? directory : dirname(created)).map(syncDirectory));
};

export const createFileEvidenceStore = ({ root }: { readonly root: string }): EvidenceStore => {
  const directoryOf = (session: string): string => join(root, checkedSession(session));
  return {
    save: async (session, event) => {
      await writeDurably(join(directoryOf(session), eventName(event.sequence)), encodeStoredEvent(event), link);
    },
    read: async (session) => {
      const directory = directoryOf(session);
      const names = await readdir(directory).catch((error: unknown) => {
        if (isNotFound(error)) {
          return undefined;
        }
        throw error;
      });
      if (names === undefined) {
        return undefined;
      }
      const events = names.filter((name) => name !== PENDING_NAME && !name.includes(TEMPORARY)).sort();
      return events.length === 0 ? undefined : Promise.all(events.map(async (name) => decodeStoredEvent(await readFile(join(directory, name), "utf8"))));
    },
    forget: async (session) => {
      await rm(directoryOf(session), { recursive: true, force: true });
    },
    savePending: async (session, event) => {
      await writeDurably(join(directoryOf(session), PENDING_NAME), encodePendingEvent(event), rename);
    },
    readPending: async (session) => {
      const text = await readFile(join(directoryOf(session), PENDING_NAME), "utf8").catch((error: unknown) => {
        if (isNotFound(error)) {
          return undefined;
        }
        throw error;
      });
      return text === undefined ? undefined : decodePendingEvent(text);
    },
    clearPending: async (session) => {
      await rm(join(directoryOf(session), PENDING_NAME), { force: true });
    },
  };
};
