import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAppender, createMemoryDriver, type Appender } from "@tessellog/appender";
import { createLogClient, type LogClientOptions } from "@tessellog/client";
import { createTlogProofMaker } from "@tessellog/client/experimental";
import {
  generateNoteKey,
  parsePolicy,
  parseSignerKey,
  parseVerifierKey,
  type NoteSigner,
  type NoteVerifier,
  type Policy,
} from "@tessellog/core";
import { createAuditRecorder, type EntryAdder, type EvidenceStore, type JsonValue } from "../../src/index.js";
import { auditEvidence, exportSession, type AuditOptions, type AuditReport } from "../../src/experimental.js";
import { sealEvent } from "../../src/seal.js";
import { createFileEvidenceStore } from "../../src/node.js";

export const LOG = "audit.example/agents";
export const UNUSED_WITNESS_VKEY = "x1.example/w+404eb6e7+BI7UVG0PQqXiEvOtLy09HbMUsqo7VtvTPnfoEgtBSviu";

export const keysFor = (
  name: string,
  seedByte: number,
): { readonly signer: NoteSigner; readonly verifier: NoteVerifier } => {
  const keys = generateNoteKey({ name, seed: new Uint8Array(32).fill(seedByte) });
  if (!keys.ok) throw new Error(keys.error);
  const signer = parseSignerKey(keys.value.signerKey);
  const verifier = parseVerifierKey(keys.value.verifierKey);
  if (!signer.ok || !verifier.ok) throw new Error("keys did not parse");
  return { signer: signer.value, verifier: verifier.value };
};

export const logKeys = keysFor(LOG, 7);
export const agentKeys = keysFor("support-agent", 1);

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
  const root = await mkdtemp(join(tmpdir(), "tessellog-audit-trail-"));
  const appender = createAppender({
    driver: createMemoryDriver(),
    signer: logKeys.signer,
    batching: { writeAtSize: 1 },
    checkpointInterval,
  });
  try {
    await test({ appender, store: await createFileEvidenceStore({ root }), root });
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

const clientOptions = ({ appender }: Trail, witnessPolicy?: Policy): LogClientOptions => ({
  fetcher: appender.reader,
  origin: LOG,
  logVerifier: logKeys.verifier,
  ...(witnessPolicy === undefined ? {} : { witnessPolicy }),
});

export const clientFor = (trail: Trail, witnessPolicy?: Policy) => createLogClient(clientOptions(trail, witnessPolicy));

export const proofsFor = (trail: Trail) => createTlogProofMaker(clientOptions(trail));

export const exported = async (trail: Trail, session = "s-1"): Promise<string> => {
  const evidence = await exportSession({ store: trail.store, proofs: proofsFor(trail), session });
  if (!evidence.ok) throw new Error(evidence.error);
  return evidence.value;
};


export const audit = (evidence: string, options: Partial<AuditOptions> = {}): Promise<AuditReport> =>
  auditEvidence({ evidence, logVerifier: logKeys.verifier, actorVerifiers: [agentKeys.verifier], ...options });

export type RecorderOptions = {
  readonly appender?: EntryAdder;
  readonly store?: EvidenceStore;
  readonly signer?: NoteSigner;
};

export const recorderFor = (trail: Trail, { appender = trail.appender, store = trail.store, signer = agentKeys.signer }: RecorderOptions = {}) =>
  createAuditRecorder({ appender, store, signer });

export type ForgedEvent = { readonly kind: string; readonly content: JsonValue; readonly sequence?: number };

export const forged = async (trail: Trail, store: EvidenceStore, events: readonly ForgedEvent[]): Promise<bigint> => {
  const indices = await Promise.all(
    events.map(async ({ kind, content, sequence }, position) => {
      const numbered = sequence ?? position;
      const event = { actor: agentKeys.signer.name, session: "s-1", sequence: numbered, time: "2026-12-24T10:00:00.000Z", kind, content };
      const { record, salt, attestation, commitment } = await sealEvent({ event, signer: agentKeys.signer });
      const { index } = await trail.appender.add(commitment);
      await store.save("s-1", { sequence: numbered, index, record, salt, attestation });
      return index;
    }),
  );
  return indices.reduce((max, index) => (index > max ? index : max), 0n);
};
