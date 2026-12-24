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
};

export const createObjectEvidenceStore = ({
  objects,
  prefix,
}: {
  readonly objects: EvidenceObjects;
  readonly prefix: string;
}): EvidenceStore => {
  const keyOf = (session: string, sequence: number): string => `${prefix}${checkedSession(session)}/${eventName(sequence)}`;
  const pendingKeyOf = (session: string): string => `${prefix}${checkedSession(session)}/${PENDING_NAME}`;
  const readAll = async (session: string): Promise<readonly StoredEvent[]> => {
    const events: StoredEvent[] = [];
    for (let sequence = 0; ; sequence += 1) {
      const data = await objects.get(keyOf(session, sequence));
      if (data === undefined) {
        return events;
      }
      events.push(decodeStoredEvent(new TextDecoder().decode(data)));
    }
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
      const events = await readAll(session);
      return events.length === 0 ? undefined : events;
    },
    forget: async (session) => {
      const events = await readAll(session);
      await objects.deleteMany([...events.map(({ sequence }) => keyOf(session, sequence)), pendingKeyOf(session)]);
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
