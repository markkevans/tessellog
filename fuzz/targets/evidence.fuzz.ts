import { auditEvidence } from "@tessellog/audit-trail/experimental";
import { logVerifier, witnessVerifier } from "./fixtures.js";

export const fuzz = async (data: Buffer): Promise<void> => {
  await auditEvidence({ evidence: data.toString("utf8"), logVerifier, actorVerifiers: [witnessVerifier] });
};
