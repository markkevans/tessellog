import { parsePolicy, parseVerifierKey, type NoteVerifier, type Policy } from "@tessellog/core";
import { auditEvidence } from "@tessellog/audit-trail/experimental";

export const EXIT_CODES = { verified: 0, failed: 1, incomplete: 2, couldNotRun: 3 } as const;

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

export type CommandOutcome = { readonly exitCode: ExitCode; readonly lines: readonly string[] };

export type AuditCommand = {
  readonly evidence: string;
  readonly logKey: string;
  readonly agentKeys: readonly string[];
  readonly policy?: string | undefined;
  readonly origin?: string | undefined;
};

const cannotAudit = (reason: string): CommandOutcome => ({
  exitCode: EXIT_CODES.couldNotRun,
  lines: [`cannot audit: ${reason}`],
});

type Parsed<T> = { readonly value: T } | { readonly reason: string };

const parseAgentKeys = (keys: readonly string[]): Parsed<readonly NoteVerifier[]> => {
  if (keys.length === 0) {
    return { reason: "give at least one agent key" };
  }
  const parsed = keys.map(parseVerifierKey);
  const invalid = parsed.flatMap((result) => (result.ok ? [] : [result.error]));
  const valid = parsed.flatMap((result) => (result.ok ? [result.value] : []));
  return invalid[0] === undefined ? { value: valid } : { reason: `invalid agent key: ${invalid[0]}` };
};

const parseOptionalPolicy = (text: string | undefined): Parsed<Policy | undefined> => {
  if (text === undefined) {
    return { value: undefined };
  }
  const policy = parsePolicy(text);
  return policy.ok ? { value: policy.value } : { reason: `invalid policy: ${policy.error}` };
};

export const runAuditCommand = async ({ evidence, logKey, agentKeys, policy, origin }: AuditCommand): Promise<CommandOutcome> => {
  const logVerifier = parseVerifierKey(logKey);
  if (!logVerifier.ok) {
    return cannotAudit(`invalid log key: ${logVerifier.error}`);
  }
  const agentVerifiers = parseAgentKeys(agentKeys);
  if ("reason" in agentVerifiers) {
    return cannotAudit(agentVerifiers.reason);
  }
  const witnessPolicy = parseOptionalPolicy(policy);
  if ("reason" in witnessPolicy) {
    return cannotAudit(witnessPolicy.reason);
  }
  const report = await auditEvidence({
    evidence,
    logVerifier: logVerifier.value,
    actorVerifiers: agentVerifiers.value,
    ...(origin === undefined ? {} : { origin }),
    ...(witnessPolicy.value === undefined ? {} : { witnessPolicy: witnessPolicy.value }),
  });
  return {
    exitCode: EXIT_CODES[report.verdict],
    lines: [report.message, ...report.problems.map((problem) => `  - ${problem}`)],
  };
};
