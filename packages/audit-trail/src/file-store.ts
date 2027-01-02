import { randomUUID } from "node:crypto";
import { link, mkdir, open, readdir, readFile, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { requireFormat } from "@tessellog/core/internal";
import { FORMAT_KIND, FORMAT_NAME, FORMAT_READS } from "./format.js";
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

const hasCode = (error: unknown, code: string): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === code;

const orMissing = <T>(reading: Promise<T>): Promise<T | undefined> =>
  reading.catch((error: unknown) => {
    if (hasCode(error, "ENOENT")) {
      return undefined;
    }
    throw error;
  });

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

export const createFileEvidenceStore = async ({ root }: { readonly root: string }): Promise<EvidenceStore> => {
  const marker = join(root, FORMAT_NAME);
  await requireFormat({
    kind: FORMAT_KIND,
    reads: FORMAT_READS,
    where: root,
    path: marker,
    read: () => orMissing(readFile(marker, "utf8")),
    write: (text) => writeDurably(marker, text, rename),
  });
  const directoryOf = (session: string): string => join(root, checkedSession(session));
  return {
    save: async (session, event) => {
      await writeDurably(join(directoryOf(session), eventName(event.sequence)), encodeStoredEvent(event), (temporary, path) =>
        link(temporary, path).catch((error: unknown) => {
          throw hasCode(error, "EEXIST") ? new RangeError(`session ${session} already has event ${event.sequence}`) : error;
        }),
      );
    },
    read: async (session) => {
      const directory = directoryOf(session);
      const names = await orMissing(readdir(directory));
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
      const text = await orMissing(readFile(join(directoryOf(session), PENDING_NAME), "utf8"));
      return text === undefined ? undefined : decodePendingEvent(text);
    },
    clearPending: async (session) => {
      await rm(join(directoryOf(session), PENDING_NAME), { force: true });
    },
  };
};
