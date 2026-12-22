import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { SessionIdSchema } from "./event.js";

const StoredEventSchema = z.strictObject({
  sequence: z.int().nonnegative(),
  index: z.string().regex(/^(?:0|[1-9][0-9]*)$/),
  record: z.string(),
  salt: z.string(),
  attestation: z.string(),
});

export type StoredEvent = {
  readonly sequence: number;
  readonly index: bigint;
  readonly record: string;
  readonly salt: string;
  readonly attestation: string;
};

export type EvidenceStore = {
  readonly save: (session: string, event: StoredEvent) => Promise<void>;
  readonly read: (session: string) => Promise<readonly StoredEvent[] | undefined>;
  readonly forget: (session: string) => Promise<void>;
};

const isNotFound = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";

const fileName = (sequence: number): string => `${String(sequence).padStart(10, "0")}.json`;

export const createEvidenceStore = ({ root }: { readonly root: string }): EvidenceStore => {
  const directoryOf = (session: string): string => {
    if (!SessionIdSchema.safeParse(session).success) {
      throw new RangeError(`invalid session id ${session}`);
    }
    return join(root, session);
  };
  const readEvent = async (directory: string, name: string): Promise<StoredEvent> => {
    const stored = StoredEventSchema.parse(JSON.parse(await readFile(join(directory, name), "utf8")));
    return { ...stored, index: BigInt(stored.index) };
  };
  return {
    save: async (session, event) => {
      const directory = directoryOf(session);
      await mkdir(directory, { recursive: true });
      const stored = { ...event, index: event.index.toString() };
      await writeFile(join(directory, fileName(event.sequence)), `${JSON.stringify(stored, null, 2)}\n`, { flag: "wx" });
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
      const events = await Promise.all(names.sort().map((name) => readEvent(directory, name)));
      return events;
    },
    forget: async (session) => {
      await rm(directoryOf(session), { recursive: true, force: true });
    },
  };
};
