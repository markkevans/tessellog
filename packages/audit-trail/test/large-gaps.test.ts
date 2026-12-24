import { describe, expect, it } from "vitest";
import { auditEvidence, createMemoryEvidenceStore, sealEvent } from "../src/index.js";
import { agentKeys, exported, logKeys, withTrail } from "./fixtures/trail.js";

describe("auditing evidence with a huge gap in its numbering", () => {
  it("reports the missing range at once, without counting through it", () =>
    withTrail(async (trail) => {
      const store = createMemoryEvidenceStore();
      const indices = await Promise.all(
        [0, 1_000_000_000].map(async (sequence) => {
          const event = { actor: agentKeys.signer.name, session: "s-1", sequence, time: "2026-12-24T10:00:00.000Z", kind: "step", content: {} };
          const { record, salt, attestation, commitment } = await sealEvent({ event, signer: agentKeys.signer });
          const { index } = await trail.appender.add(commitment);
          await store.save("s-1", { sequence, index, record, salt, attestation });
          return index;
        }),
      );
      await trail.appender.awaitPublication(indices.reduce((max, index) => (index > max ? index : max), 0n));
      const started = performance.now();
      const report = await auditEvidence({ evidence: await exported({ ...trail, store }), logVerifier: logKeys.verifier, actorVerifiers: [agentKeys.verifier] });
      expect(report.message).toBe("failed: session s-1 is missing events 1 to 999999999");
      expect(performance.now() - started).toBeLessThan(2_000);
    }), 30_000);
});
