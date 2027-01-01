import { decodeBase64, encodeBase64, failure, type Result, success } from "@tessellog/core";
import type { SubtreeVerifier } from "@tessellog/core/experimental";
import { peerFor, postToPeer } from "./peer-request.js";

export type SubtreeSigningRequest = {
  readonly start: bigint;
  readonly end: bigint;
  readonly hash: Uint8Array;
  readonly proof: readonly Uint8Array[];
  readonly checkpoint: string;
};

export type SubtreeSigningClientOptions = {
  readonly url: string;
  readonly verifier: SubtreeVerifier;
  readonly fetch?: typeof fetch | undefined;
  readonly maxReplyBytes?: number;
};

export type SubtreeSigningClient = {
  readonly signSubtree: (request: SubtreeSigningRequest, options?: { readonly signal?: AbortSignal }) => Promise<Result<Uint8Array>>;
};

export const createSubtreeSigningClient = (options: SubtreeSigningClientOptions): SubtreeSigningClient => {
  const { verifier } = options;
  const { name } = verifier;
  const peer = peerFor(options, `witness ${name}`);
  return {
    signSubtree: async ({ start, end, hash, proof, checkpoint }, { signal } = {}) => {
      const lines = [`subtree ${start} ${end}`, encodeBase64(hash), ...proof.map(encodeBase64)].map((line) => `${line}\n`).join("");
      const reply = await postToPeer(peer, "sign-subtree", { body: `${lines}\n${checkpoint}`, ...(signal === undefined ? {} : { signal }) });
      if (reply.kind === "failed") {
        return failure(reply.error);
      }
      if (!reply.ok) {
        return failure(`witness ${name} refused the subtree with status ${reply.status}: ${reply.body}`);
      }
      const signature: Result<Uint8Array> = reply.body.endsWith("\n") ? decodeBase64(reply.body.slice(0, -1)) : failure("the reply has no closing newline");
      const origin = checkpoint.slice(0, checkpoint.indexOf("\n"));
      if (!signature.ok || !(await verifier.verifySubtree({ origin, start, end, hash }, signature.value))) {
        return failure(`witness ${name} returned no valid subtree cosignature`);
      }
      return success(signature.value);
    },
  };
};
