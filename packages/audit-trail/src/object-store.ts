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
  readonly deleteMany: (keys: readonly string[]) => Promise<void>;
  readonly list: (prefix: string) => Promise<readonly string[]>;
};

export const createObjectEvidenceStore = ({
  objects,
  prefix,
}: {
  readonly objects: EvidenceObjects;
  readonly prefix: string;
}): EvidenceStore => {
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
      const key = keyOf(session, event.sequence);
      if ((await objects.get(key)) !== undefined) {
        throw new RangeError(`session ${session} already has event ${event.sequence}`);
      }
      await objects.put(key, new TextEncoder().encode(encodeStoredEvent(event)));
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
