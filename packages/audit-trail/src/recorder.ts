import type { NoteSigner } from "@tessellog/core";
import type { JsonValue } from "./canonical-json.js";
import { sealEvent } from "./seal.js";
import type { EvidenceStore } from "./store.js";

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
  const sessionFrom = (session: string, first: number): SessionRecorder => {
    let next = first;
    let previous: Promise<unknown> = Promise.resolve();
    const recordNext = async (kind: string, content: JsonValue): Promise<RecordedEvent> => {
      const sequence = next;
      const event = { actor: signer.name, session, sequence, time: clock().toISOString(), kind, content };
      const { record, salt, attestation, commitment } = await sealEvent({ event, signer });
      const { index } = await appender.add(commitment);
      await store.save(session, { sequence, index, record, salt, attestation });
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
  return {
    startSession: async (session) => {
      if ((await store.read(session)) !== undefined) {
        throw new RangeError(`session ${session} already has evidence`);
      }
      return sessionFrom(session, 0);
    },
    resumeSession: async (session) => {
      const stored = (await store.read(session)) ?? [];
      return sessionFrom(session, Math.max(-1, ...stored.map(({ sequence }) => sequence)) + 1);
    },
  };
};
