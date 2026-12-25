import { mkdtemp, readdir, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { auditEvidence, createAuditRecorder, createMemoryEvidenceStore, EvidenceBundleSchema } from "../src/index.js";
import { createFileEvidenceStore } from "../src/node.js";
import { agentKeys, exported, keysFor, logKeys, published, withTrail } from "./fixtures/trail.js";

const anEvent = (sequence: number) => ({ sequence, index: BigInt(sequence), record: "{}", salt: "", attestation: "" });

const withRoot = async (test: (root: string) => Promise<void>): Promise<void> => {
  const root = await mkdtemp(join(tmpdir(), "tessellog-edges-"));
  try {
    await test(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
};

describe("the file evidence store at its edges", () => {
  it("refuses a session id that only starts out looking safe", () =>
    withRoot(async (root) => {
      const store = createFileEvidenceStore({ root });
      await expect(store.save("ok/../../escape", anEvent(0))).rejects.toThrow(new RangeError("invalid session id ok/../../escape"));
    }));

  it("never overwrites an event it already holds", () =>
    withRoot(async (root) => {
      const store = createFileEvidenceStore({ root });
      await store.save("s-1", anEvent(0));
      await expect(store.save("s-1", anEvent(0))).rejects.toThrow(/EEXIST/);
    }));

  it("ignores the temporary files a write leaves when the process stops part-way through it", () =>
    withRoot(async (root) => {
      const store = createFileEvidenceStore({ root });
      await store.save("s-1", anEvent(0));
      await writeFile(join(root, "s-1", "0000000001.json.tmp-crashed"), "{\"seq");
      await writeFile(join(root, "s-1", "pending.json.tmp-crashed"), "{\"seq");
      expect([await store.read("s-1"), await store.readPending("s-1")]).toEqual([[anEvent(0)], undefined]);
    }));

  it("leaves no temporary files behind after writing", () =>
    withRoot(async (root) => {
      const store = createFileEvidenceStore({ root });
      await store.savePending("s-1", { sequence: 0, record: "{}", salt: "", attestation: "" });
      await store.save("s-1", anEvent(0));
      await store.savePending("s-1", { sequence: 1, record: "{}", salt: "", attestation: "" });
      expect((await readdir(join(root, "s-1"))).sort()).toEqual(["0000000000.json", "pending.json"]);
    }));

  it("forgets a session it never held without complaint", () =>
    withRoot(async (root) => {
      await expect(createFileEvidenceStore({ root }).forget("s-9")).resolves.toBeUndefined();
    }));

  it("refuses a stored event whose position isn't a whole number", () =>
    withRoot(async (root) => {
      await mkdir(join(root, "s-1"));
      await writeFile(
        join(root, "s-1", "0000000000.json"),
        JSON.stringify({ sequence: 0, index: "1a", record: "{}", salt: "", attestation: "" }),
      );
      await expect(createFileEvidenceStore({ root }).read("s-1")).rejects.toThrow(/index/);
    }));
});

describe("the file evidence store's pending event at its edges", () => {
  it("passes on a failure to read the pending event other than its absence", () =>
    withRoot(async (root) => {
      await mkdir(join(root, "s-1", "pending.json"), { recursive: true });
      await expect(createFileEvidenceStore({ root }).readPending("s-1")).rejects.toMatchObject({ code: "EISDIR" });
    }));
});

describe("the memory evidence store at its edges", () => {
  it("forgets one session and keeps the others", async () => {
    const store = createMemoryEvidenceStore();
    await store.save("s-1", anEvent(0));
    await store.save("s-2", anEvent(0));
    await store.forget("s-1");
    expect(await store.read("s-1")).toBeUndefined();
    expect(await store.read("s-2")).toHaveLength(1);
  });
});

describe("auditing at the edges", () => {
  it("names every actor in a session, in order", () =>
    withTrail(async (trail) => {
      const other = keysFor("billing-agent", 4);
      const first = await createAuditRecorder({ appender: trail.appender, store: trail.store, signer: agentKeys.signer }).startSession("s-1");
      await first.record("prompt", { text: "refund please" });
      const second = await createAuditRecorder({ appender: trail.appender, store: trail.store, signer: other.signer }).resumeSession("s-1");
      const { index } = await second.record("decision", { action: "refund" });
      await published(trail, index);
      const report = await auditEvidence({
        evidence: await exported(trail),
        logVerifier: logKeys.verifier,
        actorVerifiers: [agentKeys.verifier, other.verifier],
      });
      expect(report.message).toBe("verified: 2 events of session s-1 by billing-agent, support-agent are in audit.example/agents and match their records, but the session has no closing event, so later events may have been left out");
    }));

  it("catches the last event repeated", () =>
    withTrail(async (trail) => {
      const session = await createAuditRecorder({ appender: trail.appender, store: trail.store, signer: agentKeys.signer }).startSession("s-1");
      await session.record("prompt", { text: "a" });
      const { index } = await session.record("prompt", { text: "b" });
      await published(trail, index);
      const bundle = EvidenceBundleSchema.parse(JSON.parse(await exported(trail)));
      const repeated = JSON.stringify({ ...bundle, events: [...bundle.events, bundle.events[1]] });
      const report = await auditEvidence({ evidence: repeated, logVerifier: logKeys.verifier, actorVerifiers: [agentKeys.verifier] });
      expect(report.problems).toEqual(["session s-1 has event 1 more than once"]);
    }));

  it("can't tell that events were left off the end, which is why a session should be closed with a final event", () =>
    withTrail(async (trail) => {
      const session = await createAuditRecorder({ appender: trail.appender, store: trail.store, signer: agentKeys.signer }).startSession("s-1");
      await session.record("prompt", { text: "a" });
      const { index } = await session.record("decision", { text: "b" });
      await published(trail, index);
      const bundle = EvidenceBundleSchema.parse(JSON.parse(await exported(trail)));
      const cutShort = JSON.stringify({ ...bundle, events: bundle.events.slice(0, 1) });
      const report = await auditEvidence({ evidence: cutShort, logVerifier: logKeys.verifier, actorVerifiers: [agentKeys.verifier] });
      expect(report.verdict).toBe("verified");
    }));
});
