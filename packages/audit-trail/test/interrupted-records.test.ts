import { describe, expect, it } from "vitest";
import {
  createAuditRecorder,
  createMemoryEvidenceStore,
  type EntryAdder,
  type EvidenceStore,
} from "../src/index.js";
import { agentKeys, audit, exported, recorderFor, type Trail, withTrail } from "./fixtures/trail.js";
import { aPending, anEvent } from "./fixtures/stores.js";


const crashingOnce = (store: EvidenceStore): EvidenceStore => {
  let crashed = false;
  return {
    ...store,
    save: async (session, event) => {
      if (!crashed) {
        crashed = true;
        throw new Error("the process stopped");
      }
      return store.save(session, event);
    },
  };
};

const losingTheAdd = ({ appender }: Trail): EntryAdder => {
  let calls = 0;
  return {
    add: async (entry) => {
      calls += 1;
      if (calls === 2) {
        throw new Error("connection reset");
      }
      return appender.add(entry);
    },
  };
};

const resumeAndAudit = async (trail: Trail, store: EvidenceStore) => {
  const resumed = await recorderFor(trail, { store }).resumeSession("s-1");
  const next = await resumed.record("c", { n: 2 });
  await trail.appender.awaitPublication(next.index);
  const report = await audit(await exported({ ...trail, store }));
  return { next, report };
};

describe("an event interrupted part-way through recording", () => {
  it("keeps its record when the process stops after the add, and finishes it when the session resumes", () =>
    withTrail(async (trail) => {
      const store = createMemoryEvidenceStore();
      const first = await recorderFor(trail, { store }).startSession("s-1");
      await first.record("a", { n: 0 });
      const crashing = await recorderFor(trail, { store: crashingOnce(store) }).resumeSession("s-1");
      await expect(crashing.record("b", { n: 1 })).rejects.toThrow("the process stopped");
      expect((await store.readPending("s-1"))?.sequence).toBe(1);
      const { next, report } = await resumeAndAudit(trail, store);
      expect(next.sequence).toBe(2);
      expect(await store.readPending("s-1")).toBeUndefined();
      expect(report.message).toBe("verified: 3 events of session s-1 by support-agent are in audit.example/agents and match their records, but the session has no closing event, so later events may have been left out");
    }));

  it("leaves out an event whose add rejected, because the caller was told it failed", () =>
    withTrail(async (trail) => {
      const store = createMemoryEvidenceStore();
      const session = await recorderFor(trail, { appender: losingTheAdd(trail), store }).startSession("s-1");
      await session.record("a", { n: 0 });
      await expect(session.record("b", { n: 1 })).rejects.toThrow("connection reset");
      expect(await store.readPending("s-1")).toBeUndefined();
      const { next, report } = await resumeAndAudit(trail, store);
      expect([next.sequence, report.message, (await store.read("s-1"))?.map(({ record }) => /"kind":"([^"]+)"/.exec(record)?.[1])]).toEqual([
        1,
        "verified: 2 events of session s-1 by support-agent are in audit.example/agents and match their records, but the session has no closing event, so later events may have been left out",
        ["a", "c"],
      ]);
    }));
});

describe("sessions with an interrupted event", () => {
  it("refuses to start afresh a session that has only an interrupted event", async () => {
    const store = createMemoryEvidenceStore();
    await store.savePending("s-1", aPending(0));
    const recorder = createAuditRecorder({ appender: { add: async () => ({ index: 0n }) }, store, signer: agentKeys.signer });
    await expect(recorder.startSession("s-1")).rejects.toThrow(new RangeError("session s-1 already has evidence"));
  });

  it("only clears an interrupted event that was saved before the process stopped", async () => {
    const store = createMemoryEvidenceStore();
    await store.save("s-1", anEvent(0));
    await store.savePending("s-1", aPending(0));
    const adds: Uint8Array[] = [];
    const recorder = createAuditRecorder({ appender: { add: async (entry) => (adds.push(entry), { index: 9n }) }, store, signer: agentKeys.signer });
    const resumed = await recorder.resumeSession("s-1");
    expect(adds).toEqual([]);
    expect(await store.readPending("s-1")).toBeUndefined();
    expect((await resumed.record("next", {})).sequence).toBe(1);
  });

  it("refuses to finish an interrupted event whose salt is damaged", async () => {
    const store = createMemoryEvidenceStore();
    await store.savePending("s-1", { ...aPending(0), salt: "not base64!" });
    const recorder = createAuditRecorder({ appender: { add: async () => ({ index: 0n }) }, store, signer: agentKeys.signer });
    await expect(recorder.resumeSession("s-1")).rejects.toThrow(new RangeError("pending event 0 of session s-1 has an invalid salt"));
  });
});
