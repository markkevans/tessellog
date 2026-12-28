import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryObjectStore } from "@tessellog/driver-object-store";
import { describe, expect, it } from "vitest";
import {
  auditEvidence,
  createAuditRecorder,
  createMemoryEvidenceStore,
  createObjectEvidenceStore,
  type EntryAdder,
  type EvidenceStore,
} from "../src/index.js";
import { createFileEvidenceStore } from "../src/node.js";
import { agentKeys, exported, logKeys, withTrail, type Trail } from "./fixtures/trail.js";

const aPending = (sequence: number) => ({ sequence, record: `{"n":${sequence}}`, salt: "c2FsdA==", attestation: "signed\n" });
const anEvent = (sequence: number) => ({ ...aPending(sequence), index: BigInt(sequence) });

const crashingOnce = (store: EvidenceStore, when: "save"): EvidenceStore => {
  let crashed = false;
  return {
    ...store,
    [when]: async (...args: Parameters<EvidenceStore["save"]>) => {
      if (!crashed) {
        crashed = true;
        throw new Error("the process stopped");
      }
      return store.save(...args);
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
  const resumed = await createAuditRecorder({ appender: trail.appender, store, signer: agentKeys.signer }).resumeSession("s-1");
  const next = await resumed.record("c", { n: 2 });
  await trail.appender.awaitPublication(next.index);
  const report = await auditEvidence({ evidence: await exported({ ...trail, store }), logVerifier: logKeys.verifier, actorVerifiers: [agentKeys.verifier] });
  return { next, report };
};

describe("an event interrupted part-way through recording", () => {
  it("keeps its record when the process stops after the add, and finishes it when the session resumes", () =>
    withTrail(async (trail) => {
      const store = createMemoryEvidenceStore();
      const first = await createAuditRecorder({ appender: trail.appender, store, signer: agentKeys.signer }).startSession("s-1");
      await first.record("a", { n: 0 });
      const crashing = await createAuditRecorder({ appender: trail.appender, store: crashingOnce(store, "save"), signer: agentKeys.signer }).resumeSession("s-1");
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
      const session = await createAuditRecorder({ appender: losingTheAdd(trail), store, signer: agentKeys.signer }).startSession("s-1");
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

const withRoot = async <T>(use: (root: string) => Promise<T>): Promise<T> => {
  const root = await mkdtemp(join(tmpdir(), "tessellog-pending-"));
  try {
    return await use(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
};

const stores: readonly [string, (use: (store: EvidenceStore) => Promise<void>) => Promise<void>][] = [
  ["memory", (use) => use(createMemoryEvidenceStore())],
  ["object", (use) => use(createObjectEvidenceStore({ objects: createMemoryObjectStore(), prefix: "evidence/" }))],
  ["file", (use) => withRoot((root) => use(createFileEvidenceStore({ root })))],
];

describe.each(stores)("the %s evidence store's pending event", (_, withStore) => {
  it("holds one pending event per session, apart from the saved ones", () =>
    withStore(async (store) => {
      await store.save("s-1", anEvent(0));
      await store.savePending("s-1", aPending(1));
      expect(await store.readPending("s-1")).toEqual(aPending(1));
      expect(await store.read("s-1")).toEqual([anEvent(0)]);
      expect(await store.readPending("s-2")).toBeUndefined();
    }));

  it("replaces the pending event when a retry saves another", () =>
    withStore(async (store) => {
      await store.savePending("s-1", aPending(1));
      await store.savePending("s-1", { ...aPending(1), record: "{\"retried\":true}" });
      expect((await store.readPending("s-1"))?.record).toBe("{\"retried\":true}");
    }));

  it("clears the pending event, and forgets it with the session", () =>
    withStore(async (store) => {
      await store.savePending("s-1", aPending(0));
      await store.clearPending("s-1");
      expect(await store.readPending("s-1")).toBeUndefined();
      await store.savePending("s-1", aPending(0));
      await store.forget("s-1");
      expect(await store.readPending("s-1")).toBeUndefined();
    }));
});

describe.each(stores)("the %s evidence store's events", (_, withStore) => {
  it("knows nothing of a session whose only pending event was cleared", () =>
    withStore(async (store) => {
      await store.savePending("s-1", aPending(0));
      await store.clearPending("s-1");
      expect(await store.read("s-1")).toBeUndefined();
    }));

  it("reads and forgets every event of a session, despite gaps in its numbering", () =>
    withStore(async (store) => {
      await Promise.all([0, 2, 1_000_000_000].map((sequence) => store.save("s-1", anEvent(sequence))));
      await store.save("s-10", anEvent(0));
      expect(await store.read("s-1")).toEqual([anEvent(0), anEvent(2), anEvent(1_000_000_000)]);
      await store.forget("s-1");
      expect([await store.read("s-1"), await store.read("s-10")]).toEqual([undefined, [anEvent(0)]]);
    }));
});
