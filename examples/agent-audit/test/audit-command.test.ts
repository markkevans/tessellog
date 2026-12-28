import { describe, expect, it } from "vitest";
import { EXIT_CODES, runAuditCommand } from "../src/index.js";
import {
  AGENT_VERIFIER_KEY,
  exported,
  LOG_VERIFIER_KEY,
  recordRefund,
  UNUSED_WITNESS_VKEY,
  withTrail,
} from "./fixtures/trail.js";

describe("the agent-audit verify command", () => {
  it("exits 0 and prints the verdict for verified evidence", () =>
    withTrail(async (trail) => {
      await trail.appender.awaitPublication(await recordRefund(trail));
      expect(
        await runAuditCommand({
          evidence: await exported(trail),
          logKey: LOG_VERIFIER_KEY,
          agentKeys: [AGENT_VERIFIER_KEY],
        }),
      ).toEqual({
        exitCode: EXIT_CODES.verified,
        lines: ["verified: 4 events of session s-1 by support-agent are in audit.example/agents and match their records, but the session has no closing event, so later events may have been left out"],
      });
    }));

  it("exits 1 and lists every problem for tampered evidence", () =>
    withTrail(async (trail) => {
      await trail.appender.awaitPublication(await recordRefund(trail));
      const tampered = (await exported(trail)).replaceAll("49.99", "4999");
      expect(
        await runAuditCommand({ evidence: tampered, logKey: LOG_VERIFIER_KEY, agentKeys: [AGENT_VERIFIER_KEY] }),
      ).toEqual({
        exitCode: EXIT_CODES.failed,
        lines: [
          "failed: event 2: support-agent did not attest this record",
          "  - event 2: support-agent did not attest this record",
          "  - event 3: support-agent did not attest this record",
        ],
      });
    }));

  it("exits 2 when the witness policy is not met", () =>
    withTrail(async (trail) => {
      await trail.appender.awaitPublication(await recordRefund(trail));
      const outcome = await runAuditCommand({
        evidence: await exported(trail),
        logKey: LOG_VERIFIER_KEY,
        agentKeys: [AGENT_VERIFIER_KEY],
        policy: `witness X1 ${UNUSED_WITNESS_VKEY}\nquorum X1\n`,
      });
      expect(outcome.exitCode).toBe(EXIT_CODES.incomplete);
      expect(outcome.lines).toHaveLength(5);
    }));

  it("checks the origin it is given", () =>
    withTrail(async (trail) => {
      await trail.appender.awaitPublication(await recordRefund(trail));
      const outcome = await runAuditCommand({
        evidence: await exported(trail),
        logKey: LOG_VERIFIER_KEY,
        agentKeys: [AGENT_VERIFIER_KEY],
        origin: "audit.example/other",
      });
      expect(outcome.exitCode).toBe(EXIT_CODES.failed);
      expect(outcome.lines[0]).toBe(
        "failed: event 0: checkpoint origin audit.example/agents does not match audit.example/other",
      );
    }));

  it.each([
    ["an invalid log key", { logKey: "nope" }, "cannot audit: invalid log key: malformed key nope"],
    ["an invalid agent key", { agentKeys: ["nope"] }, "cannot audit: invalid agent key: malformed key nope"],
    ["no agent keys", { agentKeys: [] }, "cannot audit: give at least one agent key"],
    ["an invalid policy", { policy: "quorum nobody\n" }, 'cannot audit: invalid policy: quorum refers to undefined name "nobody"'],
  ])("exits 3 for %s", async (_, overrides, line) => {
      expect(
        await runAuditCommand({ evidence: "{}", logKey: LOG_VERIFIER_KEY, agentKeys: [AGENT_VERIFIER_KEY], ...overrides }),
      ).toEqual({ exitCode: EXIT_CODES.couldNotRun, lines: [line] });
  });
});
