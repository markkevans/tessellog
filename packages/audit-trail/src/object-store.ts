import { requireFormat } from "@tessellog/core/internal";
import { FORMAT_KIND, FORMAT_NAME, FORMAT_READS } from "./format.js";
import type { EvidenceStore, StoredEvent } from "./store.js";
import {
  checkedSession,
  decodePendingEvent,
  decodeStoredEvent,
  encodePendingEvent,
  encodeStoredEvent,
  eventName,
  PENDING_NAME,
} from "./stored-event.js";

export type EvidenceObjects = {
  readonly get: (key: string) => Promise<Uint8Array | undefined>;
  readonly put: (key: string, data: Uint8Array) => Promise<void>;
  readonly create: (key: string, data: Uint8Array) => Promise<boolean>;
  readonly deleteMany: (keys: readonly string[]) => Promise<void>;
  readonly list: (prefix: string) => Promise<readonly string[]>;
};

export const createObjectEvidenceStore = async ({
  objects,
  prefix,
}: {
  readonly objects: EvidenceObjects;
  readonly prefix: string;
}): Promise<EvidenceStore> => {
  const marker = `${prefix}${FORMAT_NAME}`;
  await requireFormat({
    kind: FORMAT_KIND,
    reads: FORMAT_READS,
    where: `the evidence objects under "${prefix}"`,
    path: marker,
    read: async () => {
      const data = await objects.get(marker);
      return data === undefined ? undefined : new TextDecoder().decode(data);
    },
    write: async (text) => {
      await objects.create(marker, new TextEncoder().encode(text));
    },
  });
  const sessionPrefix = (session: string): string => `${prefix}${checkedSession(session)}/`;
  const keyOf = (session: string, sequence: number): string => `${sessionPrefix(session)}${eventName(sequence)}`;
  const pendingKeyOf = (session: string): string => `${sessionPrefix(session)}${PENDING_NAME}`;
  const readEvent = async (session: string, key: string): Promise<StoredEvent> => {
    const data = await objects.get(key);
    if (data === undefined) {
      throw new Error(`${key} disappeared while session ${session} was being read`);
    }
    return decodeStoredEvent(new TextDecoder().decode(data));
  };
  return {
    save: async (session, event) => {
      if (!(await objects.create(keyOf(session, event.sequence), new TextEncoder().encode(encodeStoredEvent(event))))) {
        throw new RangeError(`session ${session} already has event ${event.sequence}`);
      }
    },
    read: async (session) => {
      const keys = (await objects.list(sessionPrefix(session))).filter((key) => key !== pendingKeyOf(session));
      return keys.length === 0 ? undefined : Promise.all(keys.map((key) => readEvent(session, key)));
    },
    forget: async (session) => {
      await objects.deleteMany(await objects.list(sessionPrefix(session)));
    },
    savePending: async (session, event) => {
      await objects.put(pendingKeyOf(session), new TextEncoder().encode(encodePendingEvent(event)));
    },
    readPending: async (session) => {
      const data = await objects.get(pendingKeyOf(session));
      return data === undefined ? undefined : decodePendingEvent(new TextDecoder().decode(data));
    },
    clearPending: async (session) => {
      await objects.deleteMany([pendingKeyOf(session)]);
    },
  };
};
