import { leafHash, verifyTlogProof, type NoteVerifier, type Policy } from "@tessellog/core";
import { EvidenceBundleSchema, type EvidenceBundle } from "./evidence.js";
import { openSealedEvent } from "./seal.js";

export type AuditVerdict = "verified" | "failed" | "incomplete";

export type AuditReport = {
  readonly verdict: AuditVerdict;
  readonly message: string;
  readonly problems: readonly string[];
};

type EventCheck =
  | { readonly kind: "verified"; readonly sequence: number; readonly actor: string }
  | { readonly kind: "failed" | "incomplete"; readonly problem: string };

export type AuditOptions = {
  readonly logVerifier: NoteVerifier;
  readonly actorVerifiers: readonly NoteVerifier[];
  readonly origin?: string;
  readonly witnessPolicy?: Policy;
};

const failedWith = (problem: string): AuditReport => ({
  verdict: "failed",
  message: `failed: ${problem}`,
  problems: [problem],
});

const parseJson = (text: string): { readonly value: unknown } | undefined => {
  try {
    const value: unknown = JSON.parse(text);
    return { value };
  } catch {
    return undefined;
  }
};

const parseBundle = (evidence: string): EvidenceBundle | AuditReport => {
  const json = parseJson(evidence);
  if (json === undefined) {
    return failedWith("evidence is not JSON");
  }
  const bundle = EvidenceBundleSchema.safeParse(json.value);
  if (!bundle.success) {
    const issues = bundle.error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`);
    return failedWith(`evidence is not an audit-trail evidence bundle: ${issues.join("; ")}`);
  }
  return bundle.data;
};

const checkEvent = async (
  bundle: EvidenceBundle,
  evidence: EvidenceBundle["events"][number],
  position: number,
  { logVerifier, actorVerifiers, origin = logVerifier.name, witnessPolicy }: AuditOptions,
): Promise<EventCheck> => {
  const opened = await openSealedEvent({ sealed: evidence, verifiers: actorVerifiers });
  if (!opened.ok) {
    return { kind: "failed", problem: `event ${position}: ${opened.error}` };
  }
  const { event, commitment } = opened.value;
  if (event.session !== bundle.session) {
    return { kind: "failed", problem: `event ${position} belongs to session ${event.session}` };
  }
  const verdict = await verifyTlogProof({
    proof: new TextEncoder().encode(evidence.proof),
    leafHash: leafHash(commitment),
    origin,
    logVerifier,
    ...(witnessPolicy === undefined ? {} : { witnessPolicy }),
  });
  return verdict.kind === "verified"
    ? { kind: "verified", sequence: event.sequence, actor: event.actor }
    : { kind: verdict.kind, problem: `event ${position}: ${verdict.error}` };
};

const gapsIn = (session: string, sequences: readonly number[]): readonly string[] => {
  const highest = Math.max(...sequences);
  return Array.from({ length: highest + 1 }, (_, sequence) => {
    const count = sequences.filter((seen) => seen === sequence).length;
    if (count === 0) {
      return [`session ${session} is missing event ${sequence}`];
    }
    return count > 1 ? [`session ${session} has event ${sequence} more than once`] : [];
  }).flat();
};

export const auditEvidence = async ({ evidence, ...options }: AuditOptions & { readonly evidence: string }): Promise<AuditReport> => {
  const bundle = parseBundle(evidence);
  if ("verdict" in bundle) {
    return bundle;
  }
  if (bundle.events.length === 0) {
    return failedWith("evidence holds no events");
  }
  const checks = await Promise.all(bundle.events.map((evidence, position) => checkEvent(bundle, evidence, position, options)));
  const failed = checks.flatMap((check) => (check.kind === "failed" ? [check.problem] : []));
  const incomplete = checks.flatMap((check) => (check.kind === "incomplete" ? [check.problem] : []));
  const verified = checks.flatMap((check) => (check.kind === "verified" ? [check] : []));
  const gaps = failed.length === 0 ? gapsIn(bundle.session, verified.map(({ sequence }) => sequence)) : [];
  const problems = [...failed, ...gaps, ...incomplete];
  const [first] = problems;
  if (first === undefined) {
    const actors = [...new Set(verified.map(({ actor }) => actor))].sort().join(", ");
    const origin = options.origin ?? options.logVerifier.name;
    return {
      verdict: "verified",
      message: `verified: ${verified.length} events of session ${bundle.session} by ${actors} are in ${origin} and match their records`,
      problems: [],
    };
  }
  const verdict = failed.length + gaps.length > 0 ? "failed" : "incomplete";
  return { verdict, message: `${verdict}: ${first}`, problems };
};
