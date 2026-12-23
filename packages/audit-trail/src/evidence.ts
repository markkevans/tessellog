import type { Result } from "@tessellog/core";
import { z } from "zod";
import type { EvidenceStore } from "./store.js";

export const EVIDENCE_FORMAT = "tessellog/audit-trail/evidence/v1";

export type ProofMaker = {
  readonly tlogProof: (request: { readonly index: bigint }) => Promise<Result<Uint8Array>>;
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
  client,
  session,
}: {
  readonly store: EvidenceStore;
  readonly client: ProofMaker;
  readonly session: string;
}): Promise<Result<string>> => {
  const stored = await store.read(session);
  if (stored === undefined) {
    return { ok: false, error: `no evidence for session ${session}` };
  }
  const proved = await Promise.all(
    stored.map(async ({ sequence, index, record, salt, attestation }): Promise<Result<ExportedEvent>> => {
      const proof = await client.tlogProof({ index });
      return proof.ok
        ? { ok: true, value: { record, salt, attestation, proof: new TextDecoder().decode(proof.value) } }
        : { ok: false, error: `event ${sequence}: ${proof.error}` };
    }),
  );
  const errors = proved.flatMap((result) => (result.ok ? [] : [result.error]));
  const events = proved.flatMap((result) => (result.ok ? [result.value] : []));
  const [firstError] = errors;
  if (firstError !== undefined) {
    return { ok: false, error: firstError };
  }
  const bundle: EvidenceBundle = { format: EVIDENCE_FORMAT, session, events };
  return { ok: true, value: `${JSON.stringify(bundle, null, 2)}\n` };
};
