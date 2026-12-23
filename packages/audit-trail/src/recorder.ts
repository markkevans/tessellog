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
}): AuditRecorder => ({
  startSession: async (session) => {
    if ((await store.read(session)) !== undefined) {
      throw new RangeError(`session ${session} already has evidence`);
    }
    let next = 0;
    return {
      record: async (kind, content) => {
        const sequence = next;
        next = sequence + 1;
        const event = { actor: signer.name, session, sequence, time: clock().toISOString(), kind, content };
        const { record, salt, attestation, commitment } = await sealEvent({ event, signer });
        const { index } = await appender.add(commitment);
        await store.save(session, { sequence, index, record, salt, attestation });
        return { sequence, index };
      },
    };
  },
});
