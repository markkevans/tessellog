import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateCosignerKey, generateNoteKey, parseCosignerKey, verifierFromKey } from "@tessellog/core";
import { serveNode } from "@tessellog/http/node";
import { createMemoryWitnessStore, createWitness } from "@tessellog/witness";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { runSnippet } from "./fixtures/scripts.js";

const keyPair = (generated: ReturnType<typeof generateNoteKey>) => {
  if (!generated.ok) throw new Error(generated.error);
  return generated.value;
};

const Evidence = z.looseObject({ events: z.array(z.looseObject({ record: z.string() })) });

const withTutorialFolder = async (test: (cwd: string) => Promise<void>): Promise<void> => {
  const cwd = await mkdtemp(join(tmpdir(), "docs-agent-audit-"));
  const log = keyPair(generateNoteKey({ name: "audit.example.com/agents" }));
  const agent = keyPair(generateNoteKey({ name: "support-agent" }));
  const witnessKeys = keyPair(generateCosignerKey({ name: "witness.example.com", algorithm: "ml-dsa-44" }));
  const cosigner = parseCosignerKey(witnessKeys.signerKey);
  if (!cosigner.ok) throw new Error(cosigner.error);
  const logVerifier = verifierFromKey(log.verifierKey);
  const witness = createWitness({
    cosigners: [cosigner.value],
    logs: [{ origin: logVerifier.name, verifiers: [logVerifier] }],
    store: createMemoryWitnessStore(),
  });
  const server = await serveNode({ handler: witness.handle, port: 0, host: "127.0.0.1", onError: console.error });
  await Promise.all([
    writeFile(join(cwd, "log.key"), `${log.signerKey}\n`),
    writeFile(join(cwd, "log.pub"), `${log.verifierKey}\n`),
    writeFile(join(cwd, "agent.key"), `${agent.signerKey}\n`),
    writeFile(join(cwd, "agent.pub"), `${agent.verifierKey}\n`),
    writeFile(join(cwd, "witnesses.policy"), `witness W ${witnessKeys.verifierKey} ${server.url}\nquorum W\n`),
  ]);
  try {
    await test(cwd);
  } finally {
    await server.close();
    await rm(cwd, { recursive: true, force: true });
  }
};

const recordedAndExported = (test: (cwd: string) => Promise<void>) => () =>
  withTutorialFolder(async (cwd) => {
    expect(await runSnippet("agent-audit/record.ts", { cwd })).toEqual({ code: 0, stdout: "recorded 6 events in session refund-1042\n", stderr: "" });
    expect(await runSnippet("agent-audit/export.ts", { cwd })).toEqual({ code: 0, stdout: "wrote refund-1042.evidence.json\n", stderr: "" });
    await test(cwd);
  });

const editEvidence = async (cwd: string, edit: (events: z.infer<typeof Evidence>["events"]) => z.infer<typeof Evidence>["events"]): Promise<void> => {
  const file = join(cwd, "refund-1042.evidence.json");
  const evidence = Evidence.parse(JSON.parse(await readFile(file, "utf8")));
  await writeFile(file, JSON.stringify({ ...evidence, events: edit(evidence.events) }, null, 2));
};

describe("the agent audit guide", () => {
  it(
    "records a witnessed session, exports its evidence, and the audit verifies it",
    recordedAndExported(async (cwd) => {
      expect(await runSnippet("agent-audit/audit.ts", { cwd })).toEqual({
        code: 0,
        stdout: "verified: 6 events of session refund-1042 by support-agent are in audit.example.com/agents and match their records\n",
        stderr: "",
      });
    }),
    60_000,
  );

  it(
    "fails the audit of a changed refund, and of evidence without the approval",
    recordedAndExported(async (cwd) => {
      const original = await readFile(join(cwd, "refund-1042.evidence.json"), "utf8");
      await editEvidence(cwd, (events) => events.map((event, i) => (i === 4 ? { ...event, record: event.record.replace("49.99", "499.99") } : event)));
      expect(await runSnippet("agent-audit/audit.ts", { cwd })).toEqual({
        code: 1,
        stdout: "failed: event 4: support-agent did not attest this record\n",
        stderr: "",
      });
      await writeFile(join(cwd, "refund-1042.evidence.json"), original);
      await editEvidence(cwd, (events) => events.filter((_, i) => i !== 3));
      expect(await runSnippet("agent-audit/audit.ts", { cwd })).toEqual({
        code: 1,
        stdout:
          "failed: session refund-1042 is missing event 3\n  also: session refund-1042's closing event says it has 6 events, but it has 5\n",
        stderr: "",
      });
    }),
    60_000,
  );
});
