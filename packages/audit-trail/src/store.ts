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

export const createMemoryEvidenceStore = (): EvidenceStore => {
  let sessions: ReadonlyMap<string, readonly StoredEvent[]> = new Map();
  return {
    save: async (session, event) => {
      const events = sessions.get(session) ?? [];
      if (events.some(({ sequence }) => sequence === event.sequence)) {
        throw new RangeError(`session ${session} already has event ${event.sequence}`);
      }
      const saved = [...events, event].sort((a, b) => a.sequence - b.sequence);
      sessions = new Map([...sessions, [session, saved]]);
    },
    read: async (session) => sessions.get(session),
    forget: async (session) => {
      sessions = new Map([...sessions].filter(([name]) => name !== session));
    },
  };
};
