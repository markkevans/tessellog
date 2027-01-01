import { createAppender, createMemoryDriver } from "@tessellog/appender";
import { createAuditRecorder, createMemoryEvidenceStore } from "@tessellog/audit-trail";
import { exportSession } from "@tessellog/audit-trail/experimental";
import { createTlogProofMaker } from "@tessellog/client/experimental";
import { generateNoteKey, signerFromKey, verifierFromKey, type NoteKeyPair } from "@tessellog/core";

export const keyPair = (name: string): NoteKeyPair => {
  const generated = generateNoteKey({ name });
  if (!generated.ok) {
    throw new Error(generated.error);
  }
  return generated.value;
};

export type SessionEvidence = {
  readonly evidence: string;
  readonly logKey: string;
  readonly actorKey: string;
};

export const sessionEvidence = async (): Promise<SessionEvidence> => {
  const log = keyPair("audit.example/log");
  const actor = keyPair("support-agent");
  const appender = createAppender({
    driver: createMemoryDriver(),
    signer: signerFromKey(log.signerKey),
    batching: { writeAtSize: 1 },
    checkpointInterval: 10,
  });
  const store = createMemoryEvidenceStore();
  const recorder = createAuditRecorder({ appender, store, signer: signerFromKey(actor.signerKey) });
  const session = await recorder.startSession("refund-1042");
  await session.record("prompt", { text: "Can I have a refund?" });
  await session.record("decision", { action: "refund", amount: 49.99 });
  const last = await session.record("decision", { action: "notify" });
  await appender.awaitPublication(last.index);
  const proofs = createTlogProofMaker({ fetcher: appender.reader, logVerifier: verifierFromKey(log.verifierKey) });
  const evidence = await exportSession({ store, proofs, session: "refund-1042" });
  await appender.shutdown();
  if (!evidence.ok) {
    throw new Error(evidence.error);
  }
  return { evidence: evidence.value, logKey: log.verifierKey, actorKey: actor.verifierKey };
};
