import { decodeBase64, type NoteSigner } from "@tessellog/core";
import type { JsonValue } from "./canonical-json.js";
import { commitmentTo, sealEvent } from "./seal.js";
import type { EvidenceStore, PendingEvent } from "./store.js";

export type EntryAdder = {
  readonly add: (entry: Uint8Array) => Promise<{ readonly index: bigint }>;
};

export type RecordedEvent = { readonly sequence: number; readonly index: bigint };

export type SessionRecorder = {
  readonly record: (kind: string, content: JsonValue) => Promise<RecordedEvent>;
  readonly close: () => Promise<RecordedEvent>;
};

export const SESSION_CLOSED = "session_closed";

const isClosing = (record: string): boolean => {
  const parsed: unknown = JSON.parse(record);
  return typeof parsed === "object" && parsed !== null && "kind" in parsed && parsed.kind === SESSION_CLOSED;
};

const closed = (session: string): RangeError => new RangeError(`session ${session} is closed`);

export type AuditRecorder = {
  readonly startSession: (session: string) => Promise<SessionRecorder>;
  readonly resumeSession: (session: string) => Promise<SessionRecorder>;
};

export const createAuditRecorder = ({
  appender,
  store,
  signer,
  clock = () => new Date(),
}: {
  readonly appender: EntryAdder;
  readonly store: EvidenceStore;
  readonly signer: NoteSigner;
  readonly clock?: () => Date;
}): AuditRecorder => {
  const addPending = async (session: string, pending: PendingEvent, commitment: Uint8Array): Promise<bigint> => {
    await store.savePending(session, pending);
    return appender.add(commitment).then(
      ({ index }) => index,
      async (error: unknown) => {
        await store.clearPending(session);
        throw error;
      },
    );
  };

  const completePending = async (session: string, pending: PendingEvent, index: bigint): Promise<bigint> => {
    await store.save(session, { ...pending, index });
    await store.clearPending(session).catch(() => undefined);
    return index;
  };

  const sessionFrom = (session: string, first: number): SessionRecorder => {
    let next = first;
    let previous: Promise<unknown> = Promise.resolve();
    let isClosed = false;
    const recordNext = async (kind: string, contentFor: (sequence: number) => JsonValue): Promise<RecordedEvent> => {
      if (isClosed) {
        throw closed(session);
      }
      const sequence = next;
      const event = { actor: signer.name, session, sequence, time: clock().toISOString(), kind, content: contentFor(sequence) };
      const { record, salt, attestation, commitment } = await sealEvent({ event, signer });
      const pending = { sequence, record, salt, attestation };
      const index = await completePending(session, pending, await addPending(session, pending, commitment));
      next = sequence + 1;
      isClosed = kind === SESSION_CLOSED;
      return { sequence, index };
    };
    const inTurn = (kind: string, contentFor: (sequence: number) => JsonValue): Promise<RecordedEvent> => {
      const recorded = previous.then(() => recordNext(kind, contentFor));
      previous = recorded.catch(() => undefined);
      return recorded;
    };
    return {
      record: (kind, content) => {
        if (kind === SESSION_CLOSED) {
          return Promise.reject(new RangeError(`"${SESSION_CLOSED}" is reserved: call close() to end a session`));
        }
        return inTurn(kind, () => content);
      },
      close: () => inTurn(SESSION_CLOSED, (sequence) => ({ events: sequence + 1 })),
    };
  };

  const finishPending = async (session: string, saved: readonly { readonly sequence: number }[]): Promise<void> => {
    const pending = await store.readPending(session);
    if (pending === undefined) {
      return;
    }
    if (saved.some(({ sequence }) => sequence === pending.sequence)) {
      await store.clearPending(session);
      return;
    }
    const salt = decodeBase64(pending.salt);
    if (salt === undefined) {
      throw new RangeError(`pending event ${pending.sequence} of session ${session} has an invalid salt`);
    }
    await completePending(session, pending, (await appender.add(commitmentTo(pending.record, salt))).index);
  };

  return {
    startSession: async (session) => {
      if ((await store.read(session)) !== undefined || (await store.readPending(session)) !== undefined) {
        throw new RangeError(`session ${session} already has evidence`);
      }
      return sessionFrom(session, 0);
    },
    resumeSession: async (session) => {
      await finishPending(session, (await store.read(session)) ?? []);
      const saved = (await store.read(session)) ?? [];
      const last = saved.at(-1);
      if (last !== undefined && isClosing(last.record)) {
        throw closed(session);
      }
      return sessionFrom(session, (last?.sequence ?? -1) + 1);
    },
  };
};
