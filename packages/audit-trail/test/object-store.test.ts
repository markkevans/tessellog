import { createMemoryObjectStore } from "@tessellog/driver-object-store";
import { describe, expect, it } from "vitest";
import { createObjectEvidenceStore } from "../src/index.js";
import { exportSession } from "../src/experimental.js";
import { anEvent } from "./fixtures/stores.js";
import { audit, proofsFor, published, recorderFor, withTrail } from "./fixtures/trail.js";

const encoder = new TextEncoder();

describe("keeping evidence in object storage, such as S3 or R2", () => {
  it("records, exports and audits a session", () =>
    withTrail(async (trail) => {
      const store = await createObjectEvidenceStore({ objects: createMemoryObjectStore(), prefix: "evidence/" });
      const session = await recorderFor(trail, { store }).startSession("s-1");
      await session.record("prompt", { text: "hello" });
      const { index } = await session.record("model_response", { text: "hi" });
      await published(trail, index);
      const evidence = await exportSession({ store, proofs: proofsFor(trail), session: "s-1" });
      if (!evidence.ok) throw new Error(evidence.error);
      const report = await audit(evidence.value);
      expect(report.verdict).toBe("verified");
    }));

  it("keeps each event under its prefix, one object per event", async () => {
    const objects = createMemoryObjectStore();
    const store = await createObjectEvidenceStore({ objects, prefix: "evidence/" });
    await store.save("s-1", anEvent(0));
    expect(await objects.get("evidence/s-1/0000000000.json")).toBeDefined();
  });

  it("keeps the first of two writers that save the same event at once", async () => {
    const store = await createObjectEvidenceStore({ objects: createMemoryObjectStore(), prefix: "evidence/" });
    const first = { ...anEvent(0), record: '{"first":true}' };
    const saved = await Promise.allSettled([store.save("s-1", first), store.save("s-1", anEvent(0))]);
    expect(saved).toEqual([
      { status: "fulfilled", value: undefined },
      { status: "rejected", reason: new RangeError("session s-1 already has event 0") },
    ]);
    expect(await store.read("s-1")).toEqual([first]);
  });

  it("refuses a session id that could escape its prefix", async () => {
    const store = await createObjectEvidenceStore({ objects: createMemoryObjectStore(), prefix: "evidence/" });
    await expect(store.save("../elsewhere", anEvent(0))).rejects.toThrow(new RangeError("invalid session id ../elsewhere"));
  });

  it("refuses an object that isn't a stored event, rather than skipping it", async () => {
    const objects = createMemoryObjectStore();
    await objects.put("evidence/s-1/0000000000.json", encoder.encode('{"sequence":"zero"}'));
    const store = await createObjectEvidenceStore({ objects, prefix: "evidence/" });
    await expect(store.read("s-1")).rejects.toThrow(/sequence/);
  });
});

describe("forgetting a session in object storage", () => {
  it("finishes a forget that stopped after deleting the first event", async () => {
    const objects = createMemoryObjectStore();
    const store = await createObjectEvidenceStore({ objects, prefix: "evidence/" });
    await Promise.all([0, 1, 2].map((sequence) => store.save("s-1", anEvent(sequence))));
    await store.savePending("s-1", { sequence: 3, record: "{}", salt: "", attestation: "" });
    await objects.delete("evidence/s-1/0000000000.json");
    expect(await store.read("s-1")).toEqual([anEvent(1), anEvent(2)]);
    await store.forget("s-1");
    expect(await objects.list("evidence/")).toEqual(["evidence/.format"]);
  });

  it("refuses to read a session whose event disappears after it was listed", async () => {
    const objects = createMemoryObjectStore();
    const store = await createObjectEvidenceStore({ objects, prefix: "evidence/" });
    await store.save("s-1", anEvent(0));
    const vanishing = await createObjectEvidenceStore({ objects: { ...objects, get: async () => undefined }, prefix: "evidence/" });
    await expect(vanishing.read("s-1")).rejects.toThrow(new Error("evidence/s-1/0000000000.json disappeared while session s-1 was being read"));
  });
});
