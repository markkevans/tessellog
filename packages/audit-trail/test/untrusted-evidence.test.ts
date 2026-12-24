import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { auditEvidence, createAuditRecorder, createMemoryEvidenceStore } from "../src/index.js";
import { agentKeys, exported, logKeys, withTrail } from "./fixtures/trail.js";

describe("auditing untrusted evidence", () => {
  it("gives a verdict for any text and never throws", () =>
    withTrail(async (trail) => {
      const store = createMemoryEvidenceStore();
      const session = await createAuditRecorder({ appender: trail.appender, store, signer: agentKeys.signer }).startSession("s-1");
      await session.record("a", { n: 1 });
      const { index } = await session.close();
      await trail.appender.awaitPublication(index);
      const valid = await exported({ ...trail, store });
      const damaged = fc
        .tuple(fc.array(fc.tuple(fc.nat(), fc.string({ unit: "binary", minLength: 1, maxLength: 3 })), { maxLength: 5 }), fc.nat({ max: valid.length }))
        .map(([edits, cut]) => {
          const edited = edits.reduce((text, [at, insert]) => text.slice(0, at % text.length) + insert + text.slice((at % text.length) + 1), valid);
          return edited.slice(0, cut === 0 ? edited.length : cut);
        });
      await fc.assert(
        fc.asyncProperty(fc.oneof(fc.string({ unit: "binary", maxLength: 400 }), damaged), async (evidence) => {
          const report = await auditEvidence({ evidence, logVerifier: logKeys.verifier, actorVerifiers: [agentKeys.verifier], requireClosed: true });
          expect(["verified", "failed", "incomplete"]).toContain(report.verdict);
        }),
        { numRuns: 60 },
      );
    }), 60_000);
});
