import { z } from "zod";
import { SessionIdSchema } from "./event.js";
import type { PendingEvent, StoredEvent } from "./store.js";

const StoredEventSchema = z.strictObject({
  sequence: z.int().nonnegative(),
  index: z.string().regex(/^(?:0|[1-9][0-9]*)$/),
  record: z.string(),
  salt: z.string(),
  attestation: z.string(),
});

const PendingEventSchema = StoredEventSchema.omit({ index: true });

export const PENDING_NAME = "pending.json";

const pendingFields = ({ sequence, record, salt, attestation }: PendingEvent): PendingEvent => ({ sequence, record, salt, attestation });

export const encodePendingEvent = (event: PendingEvent): string => `${JSON.stringify(pendingFields(event), null, 2)}\n`;

export const decodePendingEvent = (text: string): PendingEvent => PendingEventSchema.parse(JSON.parse(text));

export const encodeStoredEvent = (event: StoredEvent): string =>
  `${JSON.stringify({ ...pendingFields(event), index: event.index.toString() }, null, 2)}\n`;

export const decodeStoredEvent = (text: string): StoredEvent => {
  const stored = StoredEventSchema.parse(JSON.parse(text));
  return { ...stored, index: BigInt(stored.index) };
};

export const eventName = (sequence: number): string => `${String(sequence).padStart(10, "0")}.json`;

export const checkedSession = (session: string): string => {
  if (!SessionIdSchema.safeParse(session).success) {
    throw new RangeError(`invalid session id ${session}`);
  }
  return session;
};
