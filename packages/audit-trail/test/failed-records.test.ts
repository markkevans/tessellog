import { PushbackError } from "@tessellog/appender";
import { describe, expect, it } from "vitest";
import { auditEvidence, createAuditRecorder, type EntryAdder, type EvidenceStore } from "../src/index.js";
import { agentKeys, exported, logKeys, withTrail, type Trail } from "./fixtures/trail.js";

const flaky = ({ appender }: Trail, failOn: ReadonlySet<number>): EntryAdder => {
  let calls = 0;
  return {
    add: async (entry) => {
      calls += 1;
      if (failOn.has(calls)) {
        throw new PushbackError();
      }
      return appender.add(entry);
    },
  };
};

const audited = async (trail: Trail, last: bigint) => {
  await trail.appender.awaitPublication(last);
  return auditEvidence({ evidence: await exported(trail), logVerifier: logKeys.verifier, actorVerifiers: [agentKeys.verifier] });
};

describe("recording after an add fails", () => {
  it("gives the retried event the number the failed one would have had, so the session has no gap", () =>
    withTrail(async (trail) => {
      const session = await createAuditRecorder({ appender: flaky(trail, new Set([2])), store: trail.store, signer: agentKeys.signer }).startSession("s-1");
      await session.record("a", { n: 0 });
      await expect(session.record("b", { n: 1 })).rejects.toBeInstanceOf(PushbackError);
      const retried = await session.record("b", { n: 1 });
      expect(retried.sequence).toBe(1);
      const report = await audited(trail, retried.index);
      expect(report.message).toBe("verified: 2 events of session s-1 by support-agent are in audit.example/agents and match their records, but the session has no closing event, so later events may have been left out");
    }));

  it("numbers concurrent records without a gap when one of them fails", () =>
    withTrail(async (trail) => {
      const session = await createAuditRecorder({ appender: flaky(trail, new Set([3])), store: trail.store, signer: agentKeys.signer }).startSession("s-1");
      const outcomes = await Promise.allSettled(Array.from({ length: 5 }, (_, i) => session.record("step", { n: i })));
      const recorded = outcomes.flatMap((outcome) => (outcome.status === "fulfilled" ? [outcome.value] : []));
      expect(recorded.map(({ sequence }) => sequence)).toEqual([0, 1, 2, 3]);
      const last = recorded.at(-1)?.index ?? 0n;
      expect((await audited(trail, last)).verdict).toBe("verified");
    }));

  it("starts the session afresh after its first add failed", () =>
    withTrail(async (trail) => {
      const recorder = createAuditRecorder({ appender: flaky(trail, new Set([1])), store: trail.store, signer: agentKeys.signer });
      await expect((await recorder.startSession("s-1")).record("a", {})).rejects.toBeInstanceOf(PushbackError);
      const { index } = await (await recorder.startSession("s-1")).record("a", {});
      expect((await audited(trail, index)).verdict).toBe("verified");
    }));
});

describe("recording when the pending copy can't be cleared", () => {
  it("reports the event as recorded once it is saved, and numbers the next one after it", () =>
    withTrail(async (trail) => {
      const failures = { left: 1 };
      const store: EvidenceStore = {
        ...trail.store,
        clearPending: async (session) => {
          if (failures.left > 0) {
            failures.left -= 1;
            throw new Error("storage unavailable");
          }
          return trail.store.clearPending(session);
        },
      };
      const session = await createAuditRecorder({ appender: trail.appender, store, signer: agentKeys.signer }).startSession("s-1");
      const recorded = [await session.record("a", {}), await session.record("b", {})];
      expect(recorded.map(({ sequence }) => sequence)).toEqual([0, 1]);
      const report = await audited(trail, recorded[1]?.index ?? 0n);
      expect([report.verdict, report.problems]).toEqual(["verified", []]);
    }));
});
