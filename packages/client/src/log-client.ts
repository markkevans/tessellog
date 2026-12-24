import {
  describeCosigners,
  formatTlogProof,
  inclusionProofFromTiles,
  messageOf,
  openCheckpoint,
  policySatisfied,
  sameKey,
  type Checkpoint,
  type NoteVerifier,
  type OpenedCheckpoint,
  type Policy,
  type Result,
} from "@tessellog/core";
import { checkConsistencyWith } from "./consistency.js";
import type { LogFetcher } from "./fetcher.js";
import { proveInclusionWith, type InclusionClaim } from "./inclusion.js";
import { tlogTilesClientLayout, type ClientLayout } from "./layouts.js";
import { streamEntries, type EntryRange, type StreamedEntry } from "./streaming.js";
import { failureFrom, requireTile } from "./tiles.js";
import { checkAgainstTrust, type CheckpointStore } from "./trust.js";

export type LogClientOptions = {
  readonly fetcher: LogFetcher;
  readonly origin?: string;
  readonly logVerifier: NoteVerifier;
  readonly otherVerifiers?: readonly NoteVerifier[];
  readonly witnessPolicy?: Policy;
  readonly layout?: ClientLayout;
  readonly trustStore?: CheckpointStore;
};

export type LogClient = {
  readonly latestCheckpoint: () => Promise<Result<OpenedCheckpoint>>;
  readonly proveInclusion: (claim: InclusionClaim) => Promise<Result<void>>;
  readonly checkConsistency: (older: Checkpoint, newer: Checkpoint) => Promise<Result<void>>;
  readonly entries: (range: EntryRange) => AsyncIterable<Result<StreamedEntry>>;
  readonly tlogProof: (request: TlogProofRequest) => Promise<Result<Uint8Array>>;
  readonly tlogProofs: (request: TlogProofsRequest) => Promise<Result<readonly Uint8Array[]>>;
  readonly verifyEntry: (claim: EntryClaim) => Promise<Result<Checkpoint>>;
};

export type EntryClaim = {
  readonly entry: Uint8Array;
  readonly index: bigint;
};

export type TlogProofRequest = {
  readonly index: bigint;
  readonly extra?: Uint8Array;
};

export type TlogProofsRequest = {
  readonly indices: readonly bigint[];
  readonly extra?: Uint8Array;
};

type LatestCheckpoint = {
  readonly message: Uint8Array;
  readonly opened: OpenedCheckpoint;
};

const meetsPolicy = (
  opened: OpenedCheckpoint,
  policy: Policy | undefined,
  logVerifier: NoteVerifier,
): Result<OpenedCheckpoint> => {
  if (policy === undefined) {
    return { ok: true, value: opened };
  }
  const cosigners = opened.note.verifiedSignatures.filter((signature) => !sameKey(signature, logVerifier));
  return policySatisfied(policy, cosigners)
    ? { ok: true, value: opened }
    : {
        ok: false,
        error: `checkpoint does not satisfy the witness policy: ${describeCosigners(cosigners)}`,
      };
};

export const createLogClient = ({
  fetcher,
  logVerifier,
  origin = logVerifier.name,
  otherVerifiers = [],
  witnessPolicy,
  layout = tlogTilesClientLayout,
  trustStore,
}: LogClientOptions): LogClient => {
  const checkConsistency = checkConsistencyWith(fetcher);
  const proveInclusion = proveInclusionWith(fetcher, layout);
  const trusts = checkAgainstTrust(trustStore, checkConsistency);
  const readCheckpoint = (): Promise<Result<Uint8Array | undefined>> =>
    fetcher.readCheckpoint().then(
      (message) => ({ ok: true, value: message }),
      (error: unknown) => ({ ok: false, error: `cannot read the checkpoint: ${messageOf(error)}` }),
    );

  const readLatest = async (): Promise<Result<LatestCheckpoint>> => {
    const read = await readCheckpoint();
    if (!read.ok) {
      return read;
    }
    const message = read.value;
    if (message === undefined) {
      return { ok: false, error: "log has no published checkpoint" };
    }
    const witnessVerifiers = witnessPolicy?.witnesses.map(({ verifier }) => verifier) ?? [];
    const opened = await openCheckpoint({
      message,
      origin,
      logVerifier,
      otherVerifiers: [...otherVerifiers, ...witnessVerifiers],
    });
    const checked = opened.ok ? meetsPolicy(opened.value, witnessPolicy, logVerifier) : opened;
    if (!checked.ok) {
      return checked;
    }
    const trusted = await trusts(checked.value);
    return trusted.ok ? { ok: true, value: { message, opened: checked.value } } : trusted;
  };
  const proofAgainst = async ({ message, opened }: LatestCheckpoint, index: bigint, extra: Uint8Array | undefined): Promise<Result<Uint8Array>> => {
    const { size } = opened.checkpoint;
    if (index >= size) {
      return { ok: false, error: `index ${index} is outside a checkpoint of size ${size}` };
    }
    return inclusionProofFromTiles({ leafIndex: index, treeSize: size, readTile: requireTile(fetcher) }).then(
      (proof) => ({ ok: true, value: formatTlogProof({ index, proof, checkpoint: message, extra }) }),
      failureFrom,
    );
  };
  const isMade = (made: Result<Uint8Array>): made is { readonly ok: true; readonly value: Uint8Array } => made.ok;
  const tlogProofs = async ({ indices, extra }: TlogProofsRequest): Promise<Result<readonly Uint8Array[]>> => {
    const latest = await readLatest();
    if (!latest.ok) {
      return latest;
    }
    const made = await Promise.all(indices.map((index) => proofAgainst(latest.value, index, extra)));
    const failed = made.find((result) => !result.ok);
    return failed ?? { ok: true, value: made.filter(isMade).map(({ value }) => value) };
  };
  return {
    latestCheckpoint: async () => {
      const latest = await readLatest();
      return latest.ok ? { ok: true, value: latest.value.opened } : latest;
    },
    proveInclusion,
    checkConsistency,
    entries: (range) => streamEntries(fetcher, layout, range),
    tlogProofs,
    tlogProof: async ({ index, extra }) => {
      const latest = await readLatest();
      return latest.ok ? proofAgainst(latest.value, index, extra) : latest;
    },
    verifyEntry: async ({ entry, index }) => {
      const latest = await readLatest();
      if (!latest.ok) {
        return latest;
      }
      const { checkpoint } = latest.value.opened;
      const proven = await proveInclusion({ entry, index, checkpoint });
      return proven.ok ? { ok: true, value: checkpoint } : proven;
    },
  };
};
