import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createAppender, createMemoryDriver } from "@tessellog/appender";
import { createAuditRecorder, createMemoryEvidenceStore, exportSession } from "@tessellog/audit-trail";
import { createLogClient } from "@tessellog/client";
import { signerFromKey, verifierFromKey } from "@tessellog/core";
import { describe, expect, it } from "vitest";
import { succeeded, tessellog, withFolder } from "./run.js";

const UNMET_POLICY = "witness X1 x1.example/w+404eb6e7+BI7UVG0PQqXiEvOtLy09HbMUsqo7VtvTPnfoEgtBSviu\nquorum X1\n";

const evidenceIn = async (cwd: string): Promise<void> => {
  succeeded(await tessellog(["keygen", "--name", "audit.example/log", "--out", "log"], { cwd }));
  succeeded(await tessellog(["keygen", "--name", "support-agent", "--out", "agent"], { cwd }));
  const appender = createAppender({
    driver: createMemoryDriver(),
    signer: signerFromKey(await readFile(join(cwd, "log.key"), "utf8")),
    batching: { maxSize: 1 },
    checkpointInterval: 10,
  });
  const store = createMemoryEvidenceStore();
  const recorder = createAuditRecorder({ appender, store, signer: signerFromKey(await readFile(join(cwd, "agent.key"), "utf8")) });
  const session = await recorder.startSession("refund-1042");
  await session.record("prompt", { text: "Can I have a refund?" });
  await session.record("decision", { action: "refund", amount: 49.99 });
  const last = await session.record("decision", { action: "notify" });
  await appender.awaitPublication(last.index);
  const client = createLogClient({ fetcher: appender.reader, logVerifier: verifierFromKey(await readFile(join(cwd, "log.pub"), "utf8")) });
  const evidence = await exportSession({ store, client, session: "refund-1042" });
  await appender.shutdown();
  if (!evidence.ok) throw new Error(evidence.error);
  await writeFile(join(cwd, "evidence.json"), evidence.value);
};

const audit = (cwd: string, extra: readonly string[] = []) =>
  tessellog(["audit", "evidence.json", "--log-key", "log.pub", "--actor-key", "agent.pub", ...extra], { cwd });

const editEvidence = async (cwd: string, change: (text: string) => string): Promise<void> => {
  const path = join(cwd, "evidence.json");
  await writeFile(path, change(await readFile(path, "utf8")));
};

describe("auditing evidence from the command line", () => {
  it("exits 0 when every event checks out", () =>
    withFolder(async (cwd) => {
      await evidenceIn(cwd);
      const ran = await audit(cwd);
      expect(ran.code).toBe(0);
      expect(ran.out).toEqual([
        "verified: 3 events of session refund-1042 by support-agent are in audit.example/log and match their records, but the session has no closing event, so later events may have been left out",
      ]);
    }));

  it("warns, when the evidence verifies without a witness policy, that nothing shows the log kept one history", () =>
    withFolder(async (cwd) => {
      await evidenceIn(cwd);
      const ran = await audit(cwd);
      expect(ran.err).toEqual([
        "warning: no witness policy was given (--policy), so nothing shows that the log showed everyone the same history. Whoever runs the log could have rebuilt it.",
      ]);
    }));

  it("exits 1, and lists every problem, when records were changed", () =>
    withFolder(async (cwd) => {
      await evidenceIn(cwd);
      await editEvidence(cwd, (text) => text.replaceAll("decision", "remark"));
      const ran = await audit(cwd);
      expect(ran.code).toBe(1);
      expect(ran.err).toEqual([
        "failed: event 1: support-agent did not attest this record",
        "  also: event 2: support-agent did not attest this record",
      ]);
    }));

  it("exits 1 when closure is required and the session wasn't closed", () =>
    withFolder(async (cwd) => {
      await evidenceIn(cwd);
      const ran = await audit(cwd, ["--require-closed"]);
      expect(ran.code).toBe(1);
      expect(ran.err).toEqual([
        "failed: session refund-1042 has no closing event: its last event is 2, so events after it may have been left out",
      ]);
    }));

  it("exits 2 when the log's checkpoints lack the witnesses the policy requires", () =>
    withFolder(async (cwd) => {
      await evidenceIn(cwd);
      await writeFile(join(cwd, "unmet.policy"), UNMET_POLICY);
      const ran = await audit(cwd, ["--policy", "unmet.policy"]);
      expect(ran.code).toBe(2);
      expect(ran.err[0]).toMatch(/^incomplete: event 0: checkpoint does not satisfy the witness policy/);
    }));

  it("names a missing actor key rather than failing quietly", () =>
    withFolder(async (cwd) => {
      await evidenceIn(cwd);
      succeeded(await tessellog(["keygen", "--name", "billing-agent", "--out", "billing"], { cwd }));
      const ran = await tessellog(["audit", "evidence.json", "--log-key", "log.pub", "--actor-key", "billing.pub"], { cwd });
      expect(ran.code).toBe(1);
      expect(ran.err[0]).toBe("failed: event 0: no verifier key for support-agent");
    }));

  it("checks the log name it is given", () =>
    withFolder(async (cwd) => {
      await evidenceIn(cwd);
      const ran = await audit(cwd, ["--origin", "audit.example/other"]);
      expect(ran.code).toBe(1);
      expect(ran.err[0]).toMatch(/^failed: event 0: checkpoint origin audit\.example\/log does not match audit\.example\/other/);
    }));

  it("exits 3 for an evidence file it can't read", () =>
    withFolder(async (cwd) => {
      await evidenceIn(cwd);
      const ran = await tessellog(["audit", "missing.json", "--log-key", "log.pub", "--actor-key", "agent.pub"], { cwd });
      expect(ran.code).toBe(3);
      expect(ran.err[0]).toMatch(/^cannot run: ENOENT/);
    }));
});
