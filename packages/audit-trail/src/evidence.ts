import { failure, type Result, success } from "@tessellog/core";
import { z } from "zod";
import type { EvidenceStore } from "./store.js";

export const EVIDENCE_FORMAT = "tessellog/audit-trail/evidence/v1";

export type ProofMaker = {
  readonly makeAll: (request: { readonly indices: readonly bigint[] }) => Promise<Result<readonly Uint8Array[]>>;
};

export const EvidenceBundleSchema = z.strictObject({
  format: z.literal(EVIDENCE_FORMAT),
  session: z.string(),
  events: z.array(
    z.strictObject({
      record: z.string(),
      salt: z.string(),
      attestation: z.string(),
      proof: z.string(),
    }),
  ),
});

export type EvidenceBundle = z.infer<typeof EvidenceBundleSchema>;

type ExportedEvent = EvidenceBundle["events"][number];

export const exportSession = async ({
  store,
  proofs: proofMaker,
  session,
}: {
  readonly store: EvidenceStore;
  readonly proofs: ProofMaker;
  readonly session: string;
}): Promise<Result<string>> => {
  const stored = await store.read(session);
  if (stored === undefined) {
    return failure(`no evidence for session ${session}`);
  }
  const proofs = await proofMaker.makeAll({ indices: stored.map(({ index }) => index) });
  if (!proofs.ok) {
    return proofs;
  }
  const events = stored.map(
    ({ record, salt, attestation }, i): ExportedEvent => ({ record, salt, attestation, proof: new TextDecoder().decode(proofs.value[i]) }),
  );
  const bundle: EvidenceBundle = { format: EVIDENCE_FORMAT, session, events };
  return success(`${JSON.stringify(bundle, null, 2)}\n`);
};
