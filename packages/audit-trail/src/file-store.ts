import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { EvidenceStore } from "./store.js";
import { checkedSession, decodeStoredEvent, encodeStoredEvent, eventName } from "./stored-event.js";

const isNotFound = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";

export const createFileEvidenceStore = ({ root }: { readonly root: string }): EvidenceStore => {
  const directoryOf = (session: string): string => join(root, checkedSession(session));
  return {
    save: async (session, event) => {
      const directory = directoryOf(session);
      await mkdir(directory, { recursive: true });
      await writeFile(join(directory, eventName(event.sequence)), encodeStoredEvent(event), { flag: "wx" });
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
      return Promise.all(names.sort().map(async (name) => decodeStoredEvent(await readFile(join(directory, name), "utf8"))));
    },
    forget: async (session) => {
      await rm(directoryOf(session), { recursive: true, force: true });
    },
  };
};
