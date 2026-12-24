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
};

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
  const complete = async (session: string, pending: PendingEvent, commitment: Uint8Array): Promise<bigint> => {
    const { index } = await appender.add(commitment);
    await store.save(session, { ...pending, index });
    await store.clearPending(session);
    return index;
  };

  const sessionFrom = (session: string, first: number): SessionRecorder => {
    let next = first;
    let previous: Promise<unknown> = Promise.resolve();
    const recordNext = async (kind: string, content: JsonValue): Promise<RecordedEvent> => {
      const sequence = next;
      const event = { actor: signer.name, session, sequence, time: clock().toISOString(), kind, content };
      const { record, salt, attestation, commitment } = await sealEvent({ event, signer });
      const pending = { sequence, record, salt, attestation };
      await store.savePending(session, pending);
      const index = await complete(session, pending, commitment);
      next = sequence + 1;
      return { sequence, index };
    };
    return {
      record: (kind, content) => {
        const recorded = previous.then(() => recordNext(kind, content));
        previous = recorded.catch(() => undefined);
        return recorded;
      },
    };
  };

  const finishPending = async (session: string, saved: readonly { readonly sequence: number }[]): Promise<number> => {
    const pending = await store.readPending(session);
    if (pending === undefined) {
      return -1;
    }
    if (saved.some(({ sequence }) => sequence === pending.sequence)) {
      await store.clearPending(session);
      return pending.sequence;
    }
    const salt = decodeBase64(pending.salt);
    if (salt === undefined) {
      throw new RangeError(`pending event ${pending.sequence} of session ${session} has an invalid salt`);
    }
    await complete(session, pending, commitmentTo(pending.record, salt));
    return pending.sequence;
  };

  return {
    startSession: async (session) => {
      if ((await store.read(session)) !== undefined || (await store.readPending(session)) !== undefined) {
        throw new RangeError(`session ${session} already has evidence`);
      }
      return sessionFrom(session, 0);
    },
    resumeSession: async (session) => {
      const saved = (await store.read(session)) ?? [];
      const finished = await finishPending(session, saved);
      return sessionFrom(session, Math.max(finished, ...saved.map(({ sequence }) => sequence)) + 1);
    },
  };
};
