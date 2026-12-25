import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Policy } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import {
  auditEvidence,
  createAuditRecorder,
  createMemoryEvidenceStore,
  EvidenceBundleSchema,
  exportSession,
  type AuditReport,
  type EvidenceBundle,
} from "../src/index.js";
import {
  agentKeys,
  clientFor,
  exported,
  LOG,
  logKeys,
  policyOf,
  published,
  recordRefund,
  UNUSED_WITNESS_VKEY,
  withTrail,
} from "./fixtures/trail.js";

const audit = (evidence: string, witnessPolicy?: Policy): Promise<AuditReport> =>
  auditEvidence({
    evidence,
    logVerifier: logKeys.verifier,
    actorVerifiers: [agentKeys.verifier],
    ...(witnessPolicy === undefined ? {} : { witnessPolicy }),
  });

const parsedBundle = (evidence: string): EvidenceBundle => EvidenceBundleSchema.parse(JSON.parse(evidence));

const edited = (evidence: string, change: (bundle: EvidenceBundle) => EvidenceBundle): string =>
  JSON.stringify(change(parsedBundle(evidence)));

describe("recording a session", () => {
  it("logs one commitment per event, in order", () =>
    withTrail(async (trail) => {
      const recorder = createAuditRecorder({ appender: trail.appender, store: trail.store, signer: agentKeys.signer });
      const session = await recorder.startSession("s-1");
      expect(await session.record("prompt", { text: "hello" })).toEqual({ sequence: 0, index: 0n });
      expect(await session.record("model_response", { text: "hi" })).toEqual({ sequence: 1, index: 1n });
    }));

  it("never puts the record itself in the log", () =>
    withTrail(async (trail) => {
      await published(trail, await recordRefund(trail));
      const bundle = await trail.appender.reader.readEntryBundle({ index: 0n, width: 4 });
      expect(new TextDecoder().decode(bundle)).not.toContain("1042");
      expect(bundle?.length).toBe(4 * (2 + 32));
    }));

  it("refuses to restart a session that already has evidence", () =>
    withTrail(async (trail) => {
      await recordRefund(trail);
      const recorder = createAuditRecorder({ appender: trail.appender, store: trail.store, signer: agentKeys.signer });
      await expect(recorder.startSession("s-1")).rejects.toThrow(new RangeError("session s-1 already has evidence"));
    }));

  it("refuses a session id that could escape the evidence directory", () =>
    withTrail(async (trail) => {
      const recorder = createAuditRecorder({ appender: trail.appender, store: trail.store, signer: agentKeys.signer });
      await expect(recorder.startSession("../elsewhere")).rejects.toThrow(
        new RangeError("invalid session id ../elsewhere"),
      );
    }));
});

describe("carrying on a session after a restart", () => {
  it("numbers new events after the last one stored, so the audit sees one unbroken session", () =>
    withTrail(async (trail) => {
      const recorderFor = () => createAuditRecorder({ appender: trail.appender, store: trail.store, signer: agentKeys.signer });
      const first = await recorderFor().startSession("s-1");
      await first.record("prompt", { text: "before the restart" });
      const resumed = await recorderFor().resumeSession("s-1");
      const last = await resumed.record("prompt", { text: "after the restart" });
      expect(last.sequence).toBe(1);
      await published(trail, last.index);
      expect((await audit(await exported(trail))).verdict).toBe("verified");
    }));

  it("starts a session that has no evidence yet", () =>
    withTrail(async (trail) => {
      const resumed = await createAuditRecorder({ appender: trail.appender, store: trail.store, signer: agentKeys.signer }).resumeSession("s-1");
      expect((await resumed.record("prompt", { text: "first" })).sequence).toBe(0);
    }));
});

describe("exporting and auditing a session", () => {
  it("verifies every event of an exported session offline", () =>
    withTrail(async (trail) => {
      await published(trail, await recordRefund(trail));
      expect(await audit(await exported(trail))).toEqual({
        verdict: "verified",
        message: `verified: 4 events of session s-1 by support-agent are in ${LOG} and match their records, but the session has no closing event, so later events may have been left out`,
        problems: [],
      });
    }));

  it("reports evidence it cannot export before the log publishes it", () =>
    withTrail(async (trail) => {
      const recorder = createAuditRecorder({ appender: trail.appender, store: trail.store, signer: agentKeys.signer });
      const session = await recorder.startSession("s-1");
      await session.record("prompt", { text: "hello" });
      expect(await exportSession({ store: trail.store, client: clientFor(trail), session: "s-1" })).toEqual({
        ok: false,
        error: "index 0 is outside a checkpoint of size 0",
      });
    }, { checkpointInterval: 60_000 }));

  it("reports a session with no evidence", () =>
    withTrail(async (trail) => {
      expect(await exportSession({ store: trail.store, client: clientFor(trail), session: "s-9" })).toEqual({
        ok: false,
        error: "no evidence for session s-9",
      });
    }));

  it("reports a store it cannot read rather than treating the session as empty", () =>
    withTrail(async (trail) => {
      await writeFile(join(trail.root, "s-1"), "not a directory");
      await expect(exportSession({ store: trail.store, client: clientFor(trail), session: "s-1" })).rejects.toThrow(
        /ENOTDIR/,
      );
    }));

  it("fails a record someone edited", () =>
    withTrail(async (trail) => {
      await published(trail, await recordRefund(trail));
      const tampered = edited(await exported(trail), (bundle) => ({
        ...bundle,
        events: bundle.events.map((event) => ({ ...event, record: event.record.replace("49.99", "4999") })),
      }));
      const report = await audit(tampered);
      expect(report.verdict).toBe("failed");
      expect(report.problems).toEqual([
        "event 2: support-agent did not attest this record",
        "event 3: support-agent did not attest this record",
      ]);
    }));

  it("fails a session with an event left out", () =>
    withTrail(async (trail) => {
      await published(trail, await recordRefund(trail));
      const withoutToolCall = edited(await exported(trail), (bundle) => ({
        ...bundle,
        events: bundle.events.filter((_, position) => position !== 1),
      }));
      expect(await audit(withoutToolCall)).toEqual({
        verdict: "failed",
        message: "failed: session s-1 is missing event 1",
        problems: ["session s-1 is missing event 1"],
      });
    }));

  it("fails a session with an event repeated", () =>
    withTrail(async (trail) => {
      await published(trail, await recordRefund(trail));
      const repeated = edited(await exported(trail), (bundle) => ({
        ...bundle,
        events: [...bundle.events, ...bundle.events.slice(0, 1)],
      }));
      expect((await audit(repeated)).problems).toEqual(["session s-1 has event 0 more than once"]);
    }));

  it("fails an event from another session", () =>
    withTrail(async (trail) => {
      await recordRefund(trail, "s-1");
      await published(trail, await recordRefund(trail, "s-2"));
      const [other] = parsedBundle(await exported(trail, "s-2")).events;
      const mixed = edited(await exported(trail), (bundle) => ({
        ...bundle,
        events: bundle.events.map((event, position) => (position === 0 && other !== undefined ? other : event)),
      }));
      expect((await audit(mixed)).problems).toEqual(["event 0 belongs to session s-2"]);
    }));

  it("fails a proof that does not match the event", () =>
    withTrail(async (trail) => {
      await published(trail, await recordRefund(trail));
      const swapped = edited(await exported(trail), (bundle) => ({
        ...bundle,
        events: bundle.events.map((event, position) =>
          position === 0 ? { ...event, proof: bundle.events[1]?.proof ?? "" } : event,
        ),
      }));
      expect((await audit(swapped)).problems).toEqual([
        "event 0: inclusion proof does not lead to the checkpoint: calculated root does not match expected root",
      ]);
    }));

  it("is incomplete when the checkpoints are not witnessed as the policy requires", () =>
    withTrail(async (trail) => {
      await published(trail, await recordRefund(trail));
      const report = await audit(await exported(trail), policyOf(`witness X1 ${UNUSED_WITNESS_VKEY}\nquorum X1\n`));
      expect(report.verdict).toBe("incomplete");
      expect(report.message).toBe(
        "incomplete: event 0: checkpoint does not satisfy the witness policy: cosigned by no witnesses",
      );
      expect(report.problems).toHaveLength(4);
    }));

  it.each([
    ["evidence that is not JSON", "{", "evidence is not JSON"],
    [
      "JSON that is not an evidence bundle",
      '{"format":"something else","session":"s-1","events":[]}',
      'evidence is not an audit-trail evidence bundle: format: Invalid input: expected "tessellog/audit-trail/evidence/v1"',
    ],
  ])("fails %s", async (_, evidence, problem) => {
    expect(await audit(evidence)).toEqual({ verdict: "failed", message: `failed: ${problem}`, problems: [problem] });
  });

  it("fails a bundle with no events", async () => {
    const empty = JSON.stringify({ format: "tessellog/audit-trail/evidence/v1", session: "s-1", events: [] });
    expect((await audit(empty)).problems).toEqual(["evidence holds no events"]);
  });
});

describe("forgetting a session", () => {
  it("deletes the records and salts but leaves the log's commitments", () =>
    withTrail(async (trail) => {
      const index = await recordRefund(trail);
      await published(trail, index);
      await trail.store.forget("s-1");
      expect(await readdir(trail.root)).toEqual([]);
      expect(await exportSession({ store: trail.store, client: clientFor(trail), session: "s-1" })).toEqual({
        ok: false,
        error: "no evidence for session s-1",
      });
      const latest = await clientFor(trail).latestCheckpoint();
      expect(latest.ok && latest.value.checkpoint.size).toBe(index + 1n);
    }));
});

describe("keeping evidence in memory", () => {
  it("records, exports and audits a session without touching the disk", () =>
    withTrail(async (trail) => {
      const store = createMemoryEvidenceStore();
      const session = await createAuditRecorder({ appender: trail.appender, store, signer: agentKeys.signer }).startSession("s-1");
      await session.record("prompt", { text: "hello" });
      const { index } = await session.record("model_response", { text: "hi" });
      await published(trail, index);
      const evidence = await exportSession({ store, client: clientFor(trail), session: "s-1" });
      if (!evidence.ok) throw new Error(evidence.error);
      expect((await audit(evidence.value)).verdict).toBe("verified");
      expect(await readdir(trail.root)).toEqual([]);
    }));

  it("refuses to keep two events with the same sequence number", async () => {
    const store = createMemoryEvidenceStore();
    const event = { sequence: 0, index: 0n, record: "{}", salt: "", attestation: "" };
    await store.save("s-1", event);
    await expect(store.save("s-1", event)).rejects.toThrow(new RangeError("session s-1 already has event 0"));
  });

  it("forgets a session completely", async () => {
    const store = createMemoryEvidenceStore();
    await store.save("s-1", { sequence: 0, index: 0n, record: "{}", salt: "", attestation: "" });
    await store.forget("s-1");
    expect(await store.read("s-1")).toBeUndefined();
  });

  it("hands back events in sequence order, whatever order they were saved in", async () => {
    const store = createMemoryEvidenceStore();
    const event = (sequence: number) => ({ sequence, index: BigInt(sequence), record: "{}", salt: "", attestation: "" });
    await store.save("s-1", event(1));
    await store.save("s-1", event(0));
    expect((await store.read("s-1"))?.map(({ sequence }) => sequence)).toEqual([0, 1]);
  });
});
