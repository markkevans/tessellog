import {
  describeCosigners,
  formatTlogProof,
  inclusionProofFromTiles,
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

export type LogClientOptions = {
  readonly fetcher: LogFetcher;
  readonly origin: string;
  readonly logVerifier: NoteVerifier;
  readonly otherVerifiers?: readonly NoteVerifier[];
  readonly witnessPolicy?: Policy;
  readonly layout?: ClientLayout;
};

export type LogClient = {
  readonly latestCheckpoint: () => Promise<Result<OpenedCheckpoint>>;
  readonly proveInclusion: (claim: InclusionClaim) => Promise<Result<void>>;
  readonly checkConsistency: (older: Checkpoint, newer: Checkpoint) => Promise<Result<void>>;
  readonly entries: (range: EntryRange) => AsyncIterable<Result<StreamedEntry>>;
  readonly tlogProof: (request: TlogProofRequest) => Promise<Result<Uint8Array>>;
};

export type TlogProofRequest = {
  readonly index: bigint;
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
  origin,
  logVerifier,
  otherVerifiers = [],
  witnessPolicy,
  layout = tlogTilesClientLayout,
}: LogClientOptions): LogClient => {
  const readCheckpoint = (): Promise<Result<Uint8Array | undefined>> =>
    fetcher.readCheckpoint().then(
      (message) => ({ ok: true, value: message }),
      (error: Error) => ({ ok: false, error: `cannot read the checkpoint: ${error.message}` }),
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
    return checked.ok ? { ok: true, value: { message, opened: checked.value } } : checked;
  };
  return {
    latestCheckpoint: async () => {
      const latest = await readLatest();
      return latest.ok ? { ok: true, value: latest.value.opened } : latest;
    },
    proveInclusion: proveInclusionWith(fetcher, layout),
    checkConsistency: checkConsistencyWith(fetcher),
    entries: (range) => streamEntries(fetcher, layout, range),
    tlogProof: async ({ index, extra }) => {
      const latest = await readLatest();
      if (!latest.ok) {
        return latest;
      }
      const { message, opened } = latest.value;
      const { size } = opened.checkpoint;
      if (index >= size) {
        return { ok: false, error: `index ${index} is outside a checkpoint of size ${size}` };
      }
      return inclusionProofFromTiles({ leafIndex: index, treeSize: size, readTile: requireTile(fetcher) }).then(
        (proof) => ({
          ok: true,
          value: formatTlogProof({ index, proof, checkpoint: message, extra }),
        }),
        failureFrom,
      );
    },
  };
};
