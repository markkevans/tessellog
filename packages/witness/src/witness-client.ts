import { decodeBase64, encodeBase64, type Result } from "@tessellog/core";
import { addCheckpointBody, CONFLICT, DECIMAL_SIZE, peerFor, postToPeer, type PeerOptions, type PeerReply } from "./peer-request.js";
import { verifiedCosignatureLines } from "./signature-lines.js";

export type CheckpointSubmission = {
  readonly checkpoint: string;
  readonly size: bigint;
  readonly proof: (oldSize: bigint) => Promise<readonly Uint8Array[]>;
};

export type SubtreeSigningRequest = {
  readonly start: bigint;
  readonly end: bigint;
  readonly hash: Uint8Array;
  readonly proof: readonly Uint8Array[];
  readonly checkpoint: string;
};

export type WitnessClient = {
  readonly addCheckpoint: (submission: CheckpointSubmission, options?: { readonly signal?: AbortSignal }) => Promise<Result<string>>;
  readonly signSubtree: (request: SubtreeSigningRequest, options?: { readonly signal?: AbortSignal }) => Promise<Result<Uint8Array>>;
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
      return { ok: false, error: result.error };
    }
    if (result.kind === "conflict") {
      return { ok: false, error: `witness ${name} kept reporting a different size` };
    }
    const lines = await verifiedCosignatureLines(verifier, submission.checkpoint, result.lines);
    if (lines === undefined) {
      return { ok: false, error: `witness ${name} returned no valid cosignature` };
    }
    knownSize = submission.size;
    return { ok: true, value: lines };
  };

  return {
    addCheckpoint: async (submission, { signal } = {}) => {
      const first = await attempt(knownSize, submission, signal);
      if (first.kind !== "conflict") {
        return resolve(first, submission);
      }
      if (first.size > submission.size) {
        return {
          ok: false,
          error: `witness ${name} has cosigned a larger tree (${first.size}) than this checkpoint (${submission.size})`,
        };
      }
      knownSize = first.size;
      return resolve(await attempt(first.size, submission, signal), submission);
    },
    signSubtree: async ({ start, end, hash, proof, checkpoint }, { signal } = {}) => {
      const verifySubtree = verifier.verifySubtree;
      if (verifySubtree === undefined) {
        return { ok: false, error: `witness ${name} has an Ed25519 key, which can't sign subtrees` };
      }
      const lines = [`subtree ${start} ${end}`, encodeBase64(hash), ...proof.map(encodeBase64)].map((line) => `${line}\n`).join("");
      const reply = await post("sign-subtree", `${lines}\n${checkpoint}`, signal);
      if (reply.kind === "failed") {
        return { ok: false, error: reply.error };
      }
      if (!reply.ok) {
        return { ok: false, error: `witness ${name} refused the subtree with status ${reply.status}: ${reply.body}` };
      }
      const signature = reply.body.endsWith("\n") ? decodeBase64(reply.body.slice(0, -1)) : undefined;
      const origin = checkpoint.slice(0, checkpoint.indexOf("\n"));
      const valid = signature !== undefined && (await verifySubtree({ origin, start, end, hash }, signature));
      return valid ? { ok: true, value: signature } : { ok: false, error: `witness ${name} returned no valid subtree cosignature` };
    },
  };
};
