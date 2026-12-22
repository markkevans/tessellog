import { HASH_BYTES, leafHash, parsePolicy, parseVerifierKey, verifyTlogProof, type Policy } from "@tessellog/core";

export const EXIT_CODES = { verified: 0, failed: 1, incomplete: 2, couldNotRun: 3 } as const;

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

export type VerifyOutcome = { readonly exitCode: ExitCode; readonly message: string };

export type VerifyRequest = {
  readonly proof: Uint8Array;
  readonly verifierKey: string;
  readonly origin?: string | undefined;
  readonly policy?: string | undefined;
  readonly entry?: Uint8Array | undefined;
  readonly leafHashHex?: string | undefined;
};

const HEX_HASH = /^[0-9a-f]{64}$/;

const cannotVerify = (reason: string): VerifyOutcome => ({
  exitCode: EXIT_CODES.couldNotRun,
  message: `cannot verify: ${reason}`,
});

const leafHashFrom = ({ entry, leafHashHex }: VerifyRequest): Uint8Array | string => {
  if (entry !== undefined && leafHashHex !== undefined) {
    return "give either an entry or a leaf hash, not both";
  }
  if (entry !== undefined) {
    return leafHash(entry);
  }
  if (leafHashHex === undefined) {
    return "give either an entry or a leaf hash";
  }
  return HEX_HASH.test(leafHashHex)
    ? Uint8Array.from({ length: HASH_BYTES }, (_, i) => parseInt(leafHashHex.slice(2 * i, 2 * i + 2), 16))
    : "a leaf hash must be 64 hex digits";
};

const policyFrom = (text: string | undefined): Policy | undefined | string => {
  if (text === undefined) {
    return undefined;
  }
  const parsed = parsePolicy(text);
  return parsed.ok ? parsed.value : `invalid policy: ${parsed.error}`;
};

export const verifyProof = async (request: VerifyRequest): Promise<VerifyOutcome> => {
  const verifier = parseVerifierKey(request.verifierKey);
  if (!verifier.ok) {
    return cannotVerify(`invalid verifier key: ${verifier.error}`);
  }
  const witnessPolicy = policyFrom(request.policy);
  if (typeof witnessPolicy === "string") {
    return cannotVerify(witnessPolicy);
  }
  const hash = leafHashFrom(request);
  if (typeof hash === "string") {
    return cannotVerify(hash);
  }
  const origin = request.origin ?? verifier.value.name;
  const verdict = await verifyTlogProof({
    proof: request.proof,
    leafHash: hash,
    origin,
    logVerifier: verifier.value,
    ...(witnessPolicy === undefined ? {} : { witnessPolicy }),
  });
  switch (verdict.kind) {
    case "verified":
      return {
        exitCode: EXIT_CODES.verified,
        message: `verified: entry ${verdict.index} is in ${origin} at size ${verdict.checkpoint.size}`,
      };
    case "incomplete":
      return { exitCode: EXIT_CODES.incomplete, message: `incomplete: ${verdict.error}` };
    case "failed":
      return { exitCode: EXIT_CODES.failed, message: `failed: ${verdict.error}` };
  }
};
