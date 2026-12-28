import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openPosixDriver } from "@tessellog/driver-posix";
import { describe, expect, it } from "vitest";
import { REFUND_CONVERSATION, runAuditCommand, runDemo, scriptedClaude } from "../src/index.js";

const DEMO_TIMEOUT_MS = 20_000;

const withDirectory = async (test: (root: string) => Promise<void>): Promise<void> => {
  const root = await mkdtemp(join(tmpdir(), "tessellog-agent-demo-"));
  try {
    await test(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
};

describe("the agent audit demo", () => {
  it(
    "records a refund handled by a Strands agent on Claude, witnessed over HTTP, and the auditor catches each kind of tampering",
    () =>
      withDirectory(async (root) => {
        const result = await runDemo({ root, claude: scriptedClaude(REFUND_CONVERSATION).client });
        expect(result.refunds).toEqual([{ orderId: "1042", amount: 49.99, currency: "EUR" }]);
        expect(result.audits).toEqual([
          { scenario: "the exported evidence", verdict: "verified" },
          { scenario: "a record edited after the fact", verdict: "failed" },
          { scenario: "an event left out of the evidence", verdict: "failed" },
          { scenario: "the last events left off the end", verdict: "failed" },
          { scenario: "a policy that also requires a witness who never saw the log", verdict: "incomplete" },
        ]);
        expect(result.afterForgetting).toEqual({
          export: { ok: false, error: "no evidence for session refund-1042" },
          logSize: 10n,
        });
        const read = (name: string): Promise<string> => readFile(join(root, name), "utf8");
        expect(
          await runAuditCommand({
            evidence: await read("refund-1042.evidence.json"),
            logKey: (await read("log.pub")).trim(),
            agentKeys: [(await read("support-agent.pub")).trim()],
            policy: await read("witnesses.policy"),
          }),
        ).toEqual({
          exitCode: 0,
          lines: ["verified: 10 events of session refund-1042 by support-agent are in audit.example/agents and match their records"],
        });
      }),
    DEMO_TIMEOUT_MS,
  );

  it("stops the witness it started when the log can't be opened", () =>
    withDirectory(async (root) => {
      const holder = await openPosixDriver({ root: join(root, "log") });
      try {
        const printed: string[] = [];
        await expect(runDemo({ root, claude: scriptedClaude([]).client, print: (line) => printed.push(line) })).rejects.toThrow(
          `cannot lock log directory ${join(root, "log")}`,
        );
        const witnessUrl = printed[0]?.replace("witness listening at ", "") ?? "";
        expect(witnessUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
        await expect(fetch(witnessUrl)).rejects.toMatchObject({ cause: { code: "ECONNREFUSED" } });
      } finally {
        await holder.close();
      }
    }));

  it("refuses a log name that cannot be a key name", () =>
    withDirectory(async (root) => {
      await expect(runDemo({ root, claude: scriptedClaude([]).client, origin: "audit example" })).rejects.toThrow('invalid key name "audit example"');
    }));
});
