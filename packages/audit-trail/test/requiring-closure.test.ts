import { describe, expect, it } from "vitest";
import { auditEvidence, createAuditRecorder, createMemoryEvidenceStore, sealEvent, SESSION_CLOSED, type EvidenceStore, type JsonValue } from "../src/index.js";
import { agentKeys, exported, logKeys, withTrail, type Trail } from "./fixtures/trail.js";

const auditOf = async (trail: Trail, store: EvidenceStore, last: bigint, requireClosed?: boolean) => {
  await trail.appender.awaitPublication(last);
  const evidence = await exported({ ...trail, store });
  return auditEvidence({
    evidence,
    logVerifier: logKeys.verifier,
    actorVerifiers: [agentKeys.verifier],
    ...(requireClosed === undefined ? {} : { requireClosed }),
  });
};

const forged = async (trail: Trail, store: EvidenceStore, events: readonly { readonly kind: string; readonly content: JsonValue }[]): Promise<bigint> => {
  const indices = await Promise.all(
    events.map(async ({ kind, content }, sequence) => {
      const event = { actor: agentKeys.signer.name, session: "s-1", sequence, time: "2026-12-24T10:00:00.000Z", kind, content };
      const { record, salt, attestation, commitment } = await sealEvent({ event, signer: agentKeys.signer });
      const { index } = await trail.appender.add(commitment);
      await store.save("s-1", { sequence, index, record, salt, attestation });
      return index;
    }),
  );
  return indices.reduce((max, index) => (index > max ? index : max), 0n);
};

describe("requiring a session to be closed", () => {
  it("fails evidence whose last events were left out, when closure is required", () =>
    withTrail(async (trail) => {
      const store = createMemoryEvidenceStore();
      const session = await createAuditRecorder({ appender: trail.appender, store, signer: agentKeys.signer }).startSession("s-1");
      await session.record("login", {});
      const { index } = await session.record("read", {});
      await session.record("export-all-customers", {});
      await session.close();
      const truncated = createMemoryEvidenceStore();
      for (const event of ((await store.read("s-1")) ?? []).slice(0, 2)) {
        await truncated.save("s-1", event);
      }
      const report = await auditOf(trail, truncated, index, true);
      expect(report.verdict).toBe("failed");
      expect(report.message).toBe("failed: session s-1 has no closing event: its last event is 1, so events after it may have been left out");
    }));

  it("verifies a closed session when closure is required", () =>
    withTrail(async (trail) => {
      const store = createMemoryEvidenceStore();
      const session = await createAuditRecorder({ appender: trail.appender, store, signer: agentKeys.signer }).startSession("s-1");
      await session.record("login", {});
      const { index } = await session.close();
      const report = await auditOf(trail, store, index, true);
      expect(report.message).toBe("verified: 2 events of session s-1 by support-agent are in audit.example/agents and match their records");
    }));

  it("still verifies an unclosed session when closure isn't required", () =>
    withTrail(async (trail) => {
      const store = createMemoryEvidenceStore();
      const session = await createAuditRecorder({ appender: trail.appender, store, signer: agentKeys.signer }).startSession("s-1");
      const { index } = await session.record("login", {});
      expect(await auditOf(trail, store, index)).toEqual({
        verdict: "verified",
        message:
          "verified: 1 events of session s-1 by support-agent are in audit.example/agents and match their records, but the session has no closing event, so later events may have been left out",
        problems: [],
      });
    }));
});

describe("checking a closing event's claims", () => {
  it("fails a closing event whose count doesn't match the session", () =>
    withTrail(async (trail) => {
      const store = createMemoryEvidenceStore();
      const last = await forged(trail, store, [{ kind: "login", content: {} }, { kind: SESSION_CLOSED, content: { events: 5 } }]);
      const report = await auditOf(trail, store, last);
      expect(report.message).toBe("failed: session s-1's closing event says it has 5 events, but it has 2");
    }));

  it("fails a closing event that isn't the last event", () =>
    withTrail(async (trail) => {
      const store = createMemoryEvidenceStore();
      const last = await forged(trail, store, [
        { kind: SESSION_CLOSED, content: { events: 1 } },
        { kind: "late", content: {} },
      ]);
      const report = await auditOf(trail, store, last);
      expect(report.problems).toContain("session s-1 has events after its closing event 0");
    }));

  it.each<[string, JsonValue]>([
    ["text", "done"],
    ["null", null],
    ["a list", [1]],
    ["a count that isn't a number", { events: "one" }],
    ["a count that isn't whole", { events: 1.5 }],
  ])("fails a closing event whose content is %s instead of a count", (_, content) =>
    withTrail(async (trail) => {
      const store = createMemoryEvidenceStore();
      const last = await forged(trail, store, [{ kind: SESSION_CLOSED, content }]);
      const report = await auditOf(trail, store, last, true);
      expect(report.message).toBe("failed: session s-1's closing event doesn't say how many events it has");
    }));
});
