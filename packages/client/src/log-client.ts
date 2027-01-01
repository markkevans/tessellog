import { type Checkpoint, type NoteVerifier, type OpenedCheckpoint, type Policy, type Result, success } from "@tessellog/core";
import { checkConsistencyWith } from "./consistency.js";
import type { LogFetcher } from "./fetcher.js";
import { proveInclusionWith, type InclusionClaim } from "./inclusion.js";
import { latestCheckpointReader } from "./latest-checkpoint.js";
import { tlogTilesClientLayout, type ClientLayout } from "./layouts.js";
import { streamEntries, type EntryRange, type StreamedEntry } from "./streaming.js";
import type { CheckpointStore } from "./trust.js";
import { checkWholeLog } from "./whole-log.js";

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
  readonly verifyEntry: (claim: EntryClaim) => Promise<Result<Checkpoint>>;
  readonly checkLog: () => Promise<Result<Checkpoint>>;
};

export type EntryClaim = {
  readonly entry: Uint8Array;
  readonly index: bigint;
};

export const createLogClient = (options: LogClientOptions): LogClient => {
  const { fetcher, layout = tlogTilesClientLayout } = options;
  const checkConsistency = checkConsistencyWith(fetcher);
  const proveInclusion = proveInclusionWith(fetcher, layout);
  const proveEntry = proveInclusionWith(fetcher, layout, (index, error) => `the entry is not the one at index ${index}: ${error}`);
  const readLatest = latestCheckpointReader(options);
  return {
    latestCheckpoint: async () => {
      const latest = await readLatest();
      return latest.ok ? success(latest.value.opened) : latest;
    },
    proveInclusion,
    checkConsistency,
    entries: (range) => streamEntries(fetcher, layout, range),
    verifyEntry: async ({ entry, index }) => {
      const latest = await readLatest();
      if (!latest.ok) {
        return latest;
      }
      const { checkpoint } = latest.value.opened;
      const proven = await proveEntry({ entry, index, checkpoint });
      return proven.ok ? success(checkpoint) : proven;
    },
    checkLog: async () => {
      const latest = await readLatest();
      return latest.ok ? checkWholeLog({ fetcher, layout, checkpoint: latest.value.opened.checkpoint }) : latest;
    },
  };
};
