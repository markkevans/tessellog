import { describe, expect, it } from "vitest";
import { createAuditRecorder, createMemoryEvidenceStore, SESSION_CLOSED, type EvidenceStore } from "../src/index.js";
import { agentKeys, withTrail, type Trail } from "./fixtures/trail.js";

const recorderFor = ({ appender }: Trail, store: EvidenceStore) => createAuditRecorder({ appender, store, signer: agentKeys.signer });

const lastRecord = async (store: EvidenceStore): Promise<unknown> => {
  const events = (await store.read("s-1")) ?? [];
  return JSON.parse(events.at(-1)?.record ?? "null");
};

describe("closing a session", () => {
  it("records a closing event that counts every event, itself included", () =>
    withTrail(async (trail) => {
      const store = createMemoryEvidenceStore();
      const session = await recorderFor(trail, store).startSession("s-1");
      await session.record("prompt", { text: "hello" });
      await session.record("model_response", { text: "hi" });
      const closing = await session.close();
      expect(closing.sequence).toBe(2);
      expect(await lastRecord(store)).toMatchObject({ kind: SESSION_CLOSED, content: { events: 3 }, sequence: 2 });
    }));

  it("refuses to record or close again once closed", () =>
    withTrail(async (trail) => {
      const session = await recorderFor(trail, createMemoryEvidenceStore()).startSession("s-1");
      await session.close();
      await expect(session.record("late", {})).rejects.toThrow(new RangeError("session s-1 is closed"));
      await expect(session.close()).rejects.toThrow(new RangeError("session s-1 is closed"));
    }));

  it("refuses to resume a closed session", () =>
    withTrail(async (trail) => {
      const store = createMemoryEvidenceStore();
      await (await recorderFor(trail, store).startSession("s-1")).close();
      await expect(recorderFor(trail, store).resumeSession("s-1")).rejects.toThrow(new RangeError("session s-1 is closed"));
    }));

  it("keeps the closing kind for close(), so a session can't be closed with the wrong count", () =>
    withTrail(async (trail) => {
      const session = await recorderFor(trail, createMemoryEvidenceStore()).startSession("s-1");
      await expect(session.record(SESSION_CLOSED, { events: 99 })).rejects.toThrow(
        new RangeError(`"${SESSION_CLOSED}" is reserved: call close() to end a session`),
      );
    }));

  it("lets a closed session's last close still count if the close was interrupted and resumed", () =>
    withTrail(async (trail) => {
      const store = createMemoryEvidenceStore();
      const session = await recorderFor(trail, store).startSession("s-1");
      await session.record("prompt", { text: "hello" });
      const crashing: EvidenceStore = { ...store, save: async () => Promise.reject(new Error("the process stopped")) };
      const interrupted = await recorderFor(trail, crashing).resumeSession("s-1");
      await expect(interrupted.close()).rejects.toThrow("the process stopped");
      await expect(recorderFor(trail, store).resumeSession("s-1")).rejects.toThrow(new RangeError("session s-1 is closed"));
      expect(await lastRecord(store)).toMatchObject({ kind: SESSION_CLOSED, content: { events: 2 } });
    }));
});
