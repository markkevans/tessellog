import { type Result, success } from "@tessellog/core";
import { formatTlogProof } from "@tessellog/core/experimental";
import { proofFromFetcher } from "./inclusion.js";
import { latestCheckpointReader, type LatestCheckpoint } from "./latest-checkpoint.js";
import type { LogClientOptions } from "./log-client.js";

export type TlogProofRequest = {
  readonly index: bigint;
  readonly extra?: Uint8Array;
};

export type TlogProofsRequest = {
  readonly indices: readonly bigint[];
  readonly extra?: Uint8Array;
};

export type TlogProofMaker = {
  readonly make: (request: TlogProofRequest) => Promise<Result<Uint8Array>>;
  readonly makeAll: (request: TlogProofsRequest) => Promise<Result<readonly Uint8Array[]>>;
};

const allOrFirstFailure = <T>(results: readonly Result<T>[]): Result<readonly T[]> => {
  const failed = results.find((result) => !result.ok);
  return failed ?? success(results.filter((result) => result.ok).map(({ value }) => value));
};

export const createTlogProofMaker = (options: LogClientOptions): TlogProofMaker => {
  const readLatest = latestCheckpointReader(options);
  const proofAgainst = async ({ message, opened }: LatestCheckpoint, index: bigint, extra: Uint8Array | undefined): Promise<Result<Uint8Array>> => {
    const proof = await proofFromFetcher(options.fetcher, index, opened.checkpoint.size);
    return proof.ok ? success(formatTlogProof({ index, proof: proof.value, checkpoint: message, extra })) : proof;
  };
  return {
    make: async ({ index, extra }) => {
      const latest = await readLatest();
      return latest.ok ? proofAgainst(latest.value, index, extra) : latest;
    },
    makeAll: async ({ indices, extra }) => {
      const latest = await readLatest();
      if (!latest.ok) {
        return latest;
      }
      return allOrFirstFailure(await Promise.all(indices.map((index) => proofAgainst(latest.value, index, extra))));
    },
  };
};
