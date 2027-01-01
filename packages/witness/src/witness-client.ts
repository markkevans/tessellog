import { failure, type Result, success } from "@tessellog/core";
import { addCheckpointBody, CONFLICT, DECIMAL_SIZE, peerFor, postToPeer, type PeerOptions, type PeerReply } from "./peer-request.js";
import { verifiedCosignatureLines } from "./signature-lines.js";

export type CheckpointSubmission = {
  readonly checkpoint: string;
  readonly size: bigint;
  readonly proof: (oldSize: bigint) => Promise<readonly Uint8Array[]>;
};

export type WitnessClient = {
  readonly addCheckpoint: (submission: CheckpointSubmission, options?: { readonly signal?: AbortSignal }) => Promise<Result<string>>;
};

type Attempt =
  | { readonly kind: "cosigned"; readonly lines: string }
  | { readonly kind: "conflict"; readonly size: bigint }
  | { readonly kind: "failed"; readonly error: string };

export const createWitnessClient = (options: PeerOptions): WitnessClient => {
  const { verifier } = options;
  const name = verifier.name;
  let knownSize = 0n;

  const peer = peerFor(options, `witness ${name}`);
  const post = (path: string, body: string, signal: AbortSignal | undefined): Promise<PeerReply> =>
    postToPeer(peer, path, { body, ...(signal === undefined ? {} : { signal }) });

  const attempt = async (oldSize: bigint, submission: CheckpointSubmission, signal: AbortSignal | undefined): Promise<Attempt> => {
    const reply = await post("add-checkpoint", await addCheckpointBody(oldSize, submission), signal);
    if (reply.kind === "failed") {
      return reply;
    }
    const { body } = reply;
    if (reply.status === CONFLICT) {
      const size = body.trim();
      return DECIMAL_SIZE.test(size)
        ? { kind: "conflict", size: BigInt(size) }
        : { kind: "failed", error: `witness ${name} reported a conflict without a valid size: ${body}` };
    }
    return reply.ok
      ? { kind: "cosigned", lines: body }
      : { kind: "failed", error: `witness ${name} refused the checkpoint with status ${reply.status}: ${body}` };
  };

  const resolve = async (result: Attempt, submission: CheckpointSubmission): Promise<Result<string>> => {
    if (result.kind === "failed") {
      return failure(result.error);
    }
    if (result.kind === "conflict") {
      return failure(`witness ${name} kept reporting a different size`);
    }
    const lines = await verifiedCosignatureLines(verifier, submission.checkpoint, result.lines);
    if (lines === undefined) {
      return failure(`witness ${name} returned no valid cosignature`);
    }
    knownSize = submission.size;
    return success(lines);
  };

  return {
    addCheckpoint: async (submission, { signal } = {}) => {
      const first = await attempt(knownSize, submission, signal);
      if (first.kind !== "conflict") {
        return resolve(first, submission);
      }
      if (first.size > submission.size) {
        return failure(`witness ${name} has cosigned a larger tree (${first.size}) than this checkpoint (${submission.size})`);
      }
      knownSize = first.size;
      return resolve(await attempt(first.size, submission, signal), submission);
    },
  };
};
