import { describe, expect, it } from "vitest";
import { createMemoryEvidenceStore } from "../src/index.js";
import { audit, exported, forged, withTrail } from "./fixtures/trail.js";

describe("auditing evidence with a huge gap in its numbering", () => {
  it("reports the missing range at once, without counting through it", () =>
    withTrail(async (trail) => {
      const store = createMemoryEvidenceStore();
      const last = await forged(trail, store, [0, 1_000_000_000].map((sequence) => ({ kind: "step", content: {}, sequence })));
      await trail.appender.awaitPublication(last);
      const started = performance.now();
      const report = await audit(await exported({ ...trail, store }));
      expect(report.message).toBe("failed: session s-1 is missing events 1 to 999999999");
      expect(performance.now() - started).toBeLessThan(2_000);
    }), 30_000);
});
