import { parseTlogProof } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { auditEvidence, createAuditRecorder, createMemoryEvidenceStore, EvidenceBundleSchema } from "../src/index.js";
import { agentKeys, exported, logKeys, withTrail, type Trail } from "./fixtures/trail.js";

const checkpointsIn = (evidence: string): readonly string[] =>
  EvidenceBundleSchema.parse(JSON.parse(evidence)).events.map(({ proof }) => {
    const parsed = parseTlogProof(new TextEncoder().encode(proof));
    if (!parsed.ok) throw new Error(parsed.error);
    return new TextDecoder().decode(parsed.value.checkpoint);
  });

describe("proving a session's events against one checkpoint", () => {
  it("exports every event's proof against the same checkpoint", () =>
    withTrail(async (trail) => {
      const store = createMemoryEvidenceStore();
      const session = await createAuditRecorder({ appender: trail.appender, store, signer: agentKeys.signer }).startSession("s-1");
      await session.record("a", {});
      await session.record("b", {});
      const { index } = await session.record("c", {});
      await trail.appender.awaitPublication(index);
      expect(new Set(checkpointsIn(await exported({ ...trail, store }))).size).toBe(1);
    }));

  it("fails evidence whose events were proven against different checkpoints", () =>
    withTrail(async (trail) => {
      const store = createMemoryEvidenceStore();
      const session = await createAuditRecorder({ appender: trail.appender, store, signer: agentKeys.signer }).startSession("s-1");
      await session.record("a", {});
      const second = await session.record("b", {});
      await trail.appender.awaitPublication(second.index);
      const earlier = EvidenceBundleSchema.parse(JSON.parse(await exported({ ...trail, store })));
      const third = await session.record("c", {});
      await trail.appender.awaitPublication(third.index);
      const later = EvidenceBundleSchema.parse(JSON.parse(await exported({ ...trail, store })));
      const spliced = { ...later, events: [...earlier.events, ...later.events.slice(2)] };
      const report = await auditEvidence({ evidence: JSON.stringify(spliced), logVerifier: logKeys.verifier, actorVerifiers: [agentKeys.verifier] });
      expect(report.verdict).toBe("failed");
      expect(report.problems).toContain(
        `the events are proven against different checkpoints (sizes ${second.index + 1n} and ${third.index + 1n}): export the evidence again, against one checkpoint`,
      );
    }));

  it("fails evidence proven against two different trees of the same size, as a log that has forked", () =>
    withTrail((first) =>
      withTrail(async (second) => {
        const sessionIn = async (trail: Trail, kind: string) => {
          const store = createMemoryEvidenceStore();
          const session = await createAuditRecorder({ appender: trail.appender, store, signer: agentKeys.signer }).startSession("s-1");
          await session.record("a", {});
          const { index } = await session.record(kind, {});
          await trail.appender.awaitPublication(index);
          return EvidenceBundleSchema.parse(JSON.parse(await exported({ ...trail, store })));
        };
        const one = await sessionIn(first, "b");
        const other = await sessionIn(second, "c");
        const spliced = { ...one, events: [one.events[0], other.events[1]] };
        const report = await auditEvidence({ evidence: JSON.stringify(spliced), logVerifier: logKeys.verifier, actorVerifiers: [agentKeys.verifier] });
        expect([report.verdict, report.problems]).toEqual(["failed", ["the log signed 2 different trees of size 2, so it has shown different readers different logs"]]);
      }),
    ));
});
