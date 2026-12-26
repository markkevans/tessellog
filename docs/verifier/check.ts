import { auditEvidence } from "@tessellog/audit-trail";
import {
  fromHex,
  HASH_BYTES,
  leafHash as hashLeaf,
  parsePolicy,
  parseVerifierKey,
  verifyTlogProof,
  type NoteVerifier,
  type Policy,
  type Result,
} from "@tessellog/core";

export type Verdict = "verified" | "failed" | "incomplete" | "cannot-check";

export type Outcome = {
  readonly verdict: Verdict;
  readonly lines: readonly string[];
};

export type ProofCheck = {
  readonly proof?: Uint8Array | undefined;
  readonly logKey: string;
  readonly entry?: Uint8Array | undefined;
  readonly leafHash?: string | undefined;
  readonly policy?: string | undefined;
  readonly origin?: string | undefined;
};

export type EvidenceCheck = {
  readonly evidence?: string | undefined;
  readonly logKey: string;
  readonly actorKeys: string;
  readonly requireClosed: boolean;
  readonly policy?: string | undefined;
  readonly origin?: string | undefined;
};

const NO_POLICY_WARNING =
  "warning: no witness policy was given, so nothing shows that the log showed everyone the same history. Whoever runs the log could have rebuilt it.";

const cannotCheck = (reason: string): Outcome => ({ verdict: "cannot-check", lines: [`cannot check: ${reason}`] });

const blankToUndefined = (text: string | undefined): string | undefined => (text === undefined || text.trim() === "" ? undefined : text);

const logVerifierFrom = (key: string): Result<NoteVerifier> => {
  const parsed = parseVerifierKey(key.trim());
  return parsed.ok ? parsed : { ok: false, error: `the log key is not a verifier key: ${parsed.error}` };
};

const actorVerifiersFrom = (text: string): Result<readonly NoteVerifier[]> => {
  const keys = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  if (keys.length === 0) {
    return { ok: false, error: "give the verifier key of at least one actor" };
  }
  return keys.reduce<Result<readonly NoteVerifier[]>>((parsed, key, position) => {
    if (!parsed.ok) {
      return parsed;
    }
    const verifier = parseVerifierKey(key);
    return verifier.ok
      ? { ok: true, value: [...parsed.value, verifier.value] }
      : { ok: false, error: `actor key ${position + 1} is not a verifier key: ${verifier.error}` };
  }, { ok: true, value: [] });
};

const policyFrom = (text: string | undefined): Result<Policy | undefined> => {
  if (text === undefined) {
    return { ok: true, value: undefined };
  }
  const parsed = parsePolicy(text);
  return parsed.ok ? parsed : { ok: false, error: `the witness policy is invalid: ${parsed.error}` };
};

const leafHashFrom = (entry: Uint8Array | undefined, hex: string | undefined): Result<Uint8Array> => {
  if (entry !== undefined && hex !== undefined) {
    return { ok: false, error: "give either an entry or a leaf hash, not both" };
  }
  if (entry !== undefined) {
    return { ok: true, value: hashLeaf(entry) };
  }
  if (hex === undefined) {
    return { ok: false, error: "give either an entry or a leaf hash" };
  }
  const decoded = fromHex(hex.trim());
  return decoded.ok && decoded.value.length === HASH_BYTES ? decoded : { ok: false, error: "a leaf hash must be 64 hex digits" };
};

const withPolicyWarning = (outcome: Outcome, policy: Policy | undefined): Outcome =>
  outcome.verdict === "verified" && policy === undefined ? { ...outcome, lines: [...outcome.lines, NO_POLICY_WARNING] } : outcome;

export const checkProof = async (check: ProofCheck): Promise<Outcome> => {
  if (check.proof === undefined) {
    return cannotCheck("choose a proof file");
  }
  const logVerifier = logVerifierFrom(check.logKey);
  if (!logVerifier.ok) {
    return cannotCheck(logVerifier.error);
  }
  const policy = policyFrom(blankToUndefined(check.policy));
  if (!policy.ok) {
    return cannotCheck(policy.error);
  }
  const hash = leafHashFrom(check.entry, blankToUndefined(check.leafHash));
  if (!hash.ok) {
    return cannotCheck(hash.error);
  }
  const origin = blankToUndefined(check.origin)?.trim() ?? logVerifier.value.name;
  const verdict = await verifyTlogProof({
    proof: check.proof,
    leafHash: hash.value,
    origin,
    logVerifier: logVerifier.value,
    ...(policy.value === undefined ? {} : { witnessPolicy: policy.value }),
  });
  const line =
    verdict.kind === "verified"
      ? `verified: entry ${verdict.index} is in ${origin} at size ${verdict.checkpoint.size}`
      : `${verdict.kind}: ${verdict.error}`;
  return withPolicyWarning({ verdict: verdict.kind, lines: [line] }, policy.value);
};

export const checkEvidence = async (check: EvidenceCheck): Promise<Outcome> => {
  if (check.evidence === undefined) {
    return cannotCheck("choose an evidence file");
  }
  const logVerifier = logVerifierFrom(check.logKey);
  if (!logVerifier.ok) {
    return cannotCheck(logVerifier.error);
  }
  const actorVerifiers = actorVerifiersFrom(check.actorKeys);
  if (!actorVerifiers.ok) {
    return cannotCheck(actorVerifiers.error);
  }
  const policy = policyFrom(blankToUndefined(check.policy));
  if (!policy.ok) {
    return cannotCheck(policy.error);
  }
  const origin = blankToUndefined(check.origin)?.trim();
  const report = await auditEvidence({
    evidence: check.evidence,
    logVerifier: logVerifier.value,
    actorVerifiers: actorVerifiers.value,
    requireClosed: check.requireClosed,
    ...(origin === undefined ? {} : { origin }),
    ...(policy.value === undefined ? {} : { witnessPolicy: policy.value }),
  });
  const lines = [report.message, ...report.problems.slice(1).map((problem) => `also: ${problem}`)];
  return withPolicyWarning({ verdict: report.verdict, lines }, policy.value);
};
