import { failure, type NoteVerifier, openCheckpoint, type OpenedCheckpoint, type Policy, type Result, success } from "@tessellog/core";
import { witnessPolicyProblem } from "@tessellog/core/internal";
import { checkConsistencyWith } from "./consistency.js";
import type { LogClientOptions } from "./log-client.js";
import { resultOf } from "./result-of.js";
import { checkAgainstTrust } from "./trust.js";

export type LatestCheckpoint = {
  readonly message: Uint8Array;
  readonly opened: OpenedCheckpoint;
};

const meetsPolicy = (
  opened: OpenedCheckpoint,
  policy: Policy | undefined,
  logVerifier: NoteVerifier,
): Result<OpenedCheckpoint> => {
  const problem =
    policy === undefined ? undefined : witnessPolicyProblem({ signatures: opened.note.verifiedSignatures, policy, logKey: logVerifier });
  return problem === undefined ? success(opened) : failure(problem);
};

export const latestCheckpointReader = ({
  fetcher,
  logVerifier,
  origin = logVerifier.name,
  otherVerifiers = [],
  witnessPolicy,
  trustStore,
}: LogClientOptions): (() => Promise<Result<LatestCheckpoint>>) => {
  const trusts = checkAgainstTrust(trustStore, checkConsistencyWith(fetcher));
  const verifiers = [...otherVerifiers, ...(witnessPolicy?.witnesses.map(({ verifier }) => verifier) ?? [])];
  const readCheckpoint = async (): Promise<Result<Uint8Array>> => {
    const read = await resultOf(fetcher.readCheckpoint(), "cannot read the checkpoint");
    if (!read.ok) {
      return read;
    }
    return read.value === undefined ? failure("log has no published checkpoint") : success(read.value);
  };
  const openTrusted = async (message: Uint8Array): Promise<Result<OpenedCheckpoint>> => {
    const opened = await openCheckpoint({ message, origin, logVerifier, otherVerifiers: verifiers });
    const checked = opened.ok ? meetsPolicy(opened.value, witnessPolicy, logVerifier) : opened;
    if (!checked.ok) {
      return checked;
    }
    const trusted = await trusts(checked.value);
    return trusted.ok ? checked : trusted;
  };
  return async () => {
    const read = await readCheckpoint();
    if (!read.ok) {
      return read;
    }
    const opened = await openTrusted(read.value);
    return opened.ok ? success({ message: read.value, opened: opened.value }) : opened;
  };
};
