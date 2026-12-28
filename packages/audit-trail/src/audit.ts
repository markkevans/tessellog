import { leafHash, toHex, verifyTlogProof, type NoteVerifier, type Policy } from "@tessellog/core";
import { EvidenceBundleSchema, type EvidenceBundle } from "./evidence.js";
import type { JsonValue } from "./canonical-json.js";
import { SESSION_CLOSED } from "./recorder.js";
import { openSealedEvent } from "./seal.js";

export type AuditVerdict = "verified" | "failed" | "incomplete";

export type AuditReport = {
  readonly verdict: AuditVerdict;
  readonly message: string;
  readonly problems: readonly string[];
};

type VerifiedEvent = {
  readonly kind: "verified";
  readonly sequence: number;
  readonly actor: string;
  readonly eventKind: string;
  readonly content: JsonValue;
  readonly checkpointSize: bigint;
  readonly tree: string;
};

type EventCheck = VerifiedEvent | { readonly kind: "failed" | "incomplete"; readonly problem: string };

export type AuditOptions = {
  readonly logVerifier: NoteVerifier;
  readonly actorVerifiers: readonly NoteVerifier[];
  readonly origin?: string;
  readonly witnessPolicy?: Policy;
  readonly requireClosed?: boolean;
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
    ? {
        kind: "verified",
        sequence: event.sequence,
        actor: event.actor,
        eventKind: event.kind,
        content: event.content,
        checkpointSize: verdict.checkpoint.size,
        tree: `${verdict.checkpoint.size} ${toHex(verdict.checkpoint.rootHash)}`,
      }
    : { kind: verdict.kind, problem: `event ${position}: ${verdict.error}` };
};

const missingBetween = (session: string, from: number, to: number): readonly string[] => {
  if (from > to) {
    return [];
  }
  return [from === to ? `session ${session} is missing event ${from}` : `session ${session} is missing events ${from} to ${to}`];
};

const gapsIn = (session: string, sequences: readonly number[]): readonly string[] => {
  const ordered = [...sequences].sort((a, b) => a - b);
  const distinct = ordered.filter((sequence, i) => sequence !== ordered[i - 1]);
  const missing = distinct.flatMap((sequence, i) => missingBetween(session, (distinct[i - 1] ?? -1) + 1, sequence - 1));
  const repeats = ordered.filter((sequence, i) => sequence === ordered[i - 1]);
  const repeated = repeats
    .filter((sequence, i) => sequence !== repeats[i - 1])
    .map((sequence) => `session ${session} has event ${sequence} more than once`);
  return [...missing, ...repeated];
};

const closedCount = (content: JsonValue): number | undefined => {
  if (typeof content !== "object" || content === null || Array.isArray(content)) {
    return undefined;
  }
  const events = content["events"];
  return typeof events === "number" && Number.isInteger(events) ? events : undefined;
};

const closureProblems = (session: string, verified: readonly VerifiedEvent[], requireClosed: boolean): readonly string[] => {
  const ordered = [...verified].sort((a, b) => a.sequence - b.sequence);
  const closing = ordered.find(({ eventKind }) => eventKind === SESSION_CLOSED);
  const last = ordered.at(-1);
  if (closing === undefined) {
    return requireClosed && last !== undefined
      ? [`session ${session} has no closing event: its last event is ${last.sequence}, so events after it may have been left out`]
      : [];
  }
  if (closing !== last) {
    return [`session ${session} has events after its closing event ${closing.sequence}`];
  }
  const count = closedCount(closing.content);
  if (count === undefined) {
    return [`session ${session}'s closing event doesn't say how many events it has`];
  }
  return count === ordered.length ? [] : [`session ${session}'s closing event says it has ${count} events, but it has ${ordered.length}`];
};

const checkpointProblems = (verified: readonly VerifiedEvent[]): readonly string[] => {
  const trees = new Map(verified.map(({ tree, checkpointSize }) => [tree, checkpointSize]));
  if (trees.size < 2) {
    return [];
  }
  const sizes = [...new Set(trees.values())].sort((a, b) => Number(a - b));
  const forked = sizes.flatMap((size) => {
    const count = [...trees.values()].filter((treeSize) => treeSize === size).length;
    return count > 1 ? [`the log signed ${count} different trees of size ${size}, so it has shown different readers different logs`] : [];
  });
  return forked.length > 0
    ? forked
    : [`the events are proven against different checkpoints (sizes ${sizes.join(" and ")}): export the evidence again, against one checkpoint`];
};

type EventChecks = {
  readonly failed: readonly string[];
  readonly incomplete: readonly string[];
  readonly verified: readonly VerifiedEvent[];
};

const checkEvents = async (bundle: EvidenceBundle, options: AuditOptions): Promise<EventChecks> => {
  const checks = await Promise.all(bundle.events.map((evidence, position) => checkEvent(bundle, evidence, position, options)));
  return {
    failed: checks.flatMap((check) => (check.kind === "failed" ? [check.problem] : [])),
    incomplete: checks.flatMap((check) => (check.kind === "incomplete" ? [check.problem] : [])),
    verified: checks.flatMap((check) => (check.kind === "verified" ? [check] : [])),
  };
};

const sessionProblems = (session: string, verified: readonly VerifiedEvent[], requireClosed: boolean): readonly string[] => [
  ...gapsIn(session, verified.map(({ sequence }) => sequence)),
  ...closureProblems(session, verified, requireClosed),
  ...checkpointProblems(verified),
];

const verifiedMessage = (session: string, verified: readonly VerifiedEvent[], origin: string): string => {
  const actors = [...new Set(verified.map(({ actor }) => actor))].sort().join(", ");
  const open = verified.some(({ eventKind }) => eventKind === SESSION_CLOSED)
    ? ""
    : ", but the session has no closing event, so later events may have been left out";
  return `verified: ${verified.length} events of session ${session} by ${actors} are in ${origin} and match their records${open}`;
};

export const auditEvidence = async ({ evidence, ...options }: AuditOptions & { readonly evidence: string }): Promise<AuditReport> => {
  const bundle = parseBundle(evidence);
  if ("verdict" in bundle) {
    return bundle;
  }
  if (bundle.events.length === 0) {
    return failedWith("evidence holds no events");
  }
  const { failed, incomplete, verified } = await checkEvents(bundle, options);
  const session = failed.length === 0 ? sessionProblems(bundle.session, verified, options.requireClosed === true) : [];
  const problems = [...failed, ...session, ...incomplete];
  const [first] = problems;
  if (first === undefined) {
    return { verdict: "verified", message: verifiedMessage(bundle.session, verified, options.origin ?? options.logVerifier.name), problems: [] };
  }
  const verdict = failed.length + session.length > 0 ? "failed" : "incomplete";
  return { verdict, message: `${verdict}: ${first}`, problems };
};
