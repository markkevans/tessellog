import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAppender, createMemoryDriver, type Appender } from "@tessellog/appender";
import { createLogClient } from "@tessellog/client";
import {
  generateNoteKey,
  parsePolicy,
  parseSignerKey,
  parseVerifierKey,
  type NoteSigner,
  type NoteVerifier,
  type Policy,
} from "@tessellog/core";
import { createAuditRecorder, exportSession, type EvidenceStore } from "@tessellog/audit-trail";
import { createFileEvidenceStore } from "@tessellog/audit-trail/node";

export const LOG = "audit.example/agents";
export const UNUSED_WITNESS_VKEY = "x1.example/w+404eb6e7+BI7UVG0PQqXiEvOtLy09HbMUsqo7VtvTPnfoEgtBSviu";

export const keysFor = (
  name: string,
  seedByte: number,
): { readonly signer: NoteSigner; readonly verifier: NoteVerifier; readonly verifierKey: string } => {
  const keys = generateNoteKey({ name, seed: new Uint8Array(32).fill(seedByte) });
  if (!keys.ok) throw new Error(keys.error);
  const signer = parseSignerKey(keys.value.signerKey);
  const verifier = parseVerifierKey(keys.value.verifierKey);
  if (!signer.ok || !verifier.ok) throw new Error("keys did not parse");
  return { signer: signer.value, verifier: verifier.value, verifierKey: keys.value.verifierKey };
};

export const logKeys = keysFor(LOG, 7);
export const agentKeys = keysFor("support-agent", 1);

export const LOG_VERIFIER_KEY = logKeys.verifierKey;
export const AGENT_VERIFIER_KEY = agentKeys.verifierKey;

export const policyOf = (text: string): Policy => {
  const parsed = parsePolicy(text);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
};

export type Trail = {
  readonly appender: Appender;
  readonly store: EvidenceStore;
  readonly root: string;
};

export const withTrail = async (
  test: (trail: Trail) => Promise<void>,
  { checkpointInterval = 10 }: { readonly checkpointInterval?: number } = {},
): Promise<void> => {
  const root = await mkdtemp(join(tmpdir(), "tessellog-agent-audit-"));
  const appender = createAppender({
    driver: createMemoryDriver(),
    signer: logKeys.signer,
    batching: { maxSize: 1 },
    checkpointInterval,
  });
  try {
    await test({ appender, store: createFileEvidenceStore({ root }), root });
  } finally {
    await appender.shutdown();
    await rm(root, { recursive: true, force: true });
  }
};

const clock = (): (() => Date) => {
  let tick = 0;
  return () => new Date(Date.UTC(2026, 11, 22, 10, 0, tick++));
};

export const recordRefund = async ({ appender, store }: Trail, session = "s-1"): Promise<bigint> => {
  const recorder = createAuditRecorder({ appender, store, signer: agentKeys.signer, clock: clock() });
  const trail = await recorder.startSession(session);
  await trail.record("prompt", { text: "Order 1042 arrived broken. Can I get a refund?" });
  await trail.record("tool_call", { tool: "lookup_order", input: { orderId: "1042" } });
  await trail.record("tool_result", { tool: "lookup_order", output: { status: "delivered", amount: 49.99 } });
  const { index } = await trail.record("decision", { action: "refund", amount: 49.99 });
  return index;
};

export const published = async ({ appender }: Trail, index: bigint): Promise<void> => {
  await appender.awaitPublication(index);
};

export const clientFor = ({ appender }: Trail, witnessPolicy?: Policy) =>
  createLogClient({
    fetcher: appender.reader,
    origin: LOG,
    logVerifier: logKeys.verifier,
    ...(witnessPolicy === undefined ? {} : { witnessPolicy }),
  });

export const exported = async (trail: Trail, session = "s-1"): Promise<string> => {
  const evidence = await exportSession({ store: trail.store, client: clientFor(trail), session });
  if (!evidence.ok) throw new Error(evidence.error);
  return evidence.value;
};

