import { decodeBase64, encodeBase64, messageOf, noteText, openNote, readCapped, type NoteVerifier, type Result } from "@tessellog/core";

const CONFLICT = 409;
const DECIMAL_SIZE = /^[0-9]+$/;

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

type Reply = { readonly kind: "reply"; readonly status: number; readonly ok: boolean; readonly body: string } | { readonly kind: "failed"; readonly error: string };

type Attempt =
  | { readonly kind: "cosigned"; readonly lines: string }
  | { readonly kind: "conflict"; readonly size: bigint }
  | { readonly kind: "failed"; readonly error: string };

const withTrailingSlash = (url: string): string => (url.endsWith("/") ? url : `${url}/`);

const requestBody = async (oldSize: bigint, submission: CheckpointSubmission): Promise<string> => {
  const proof = oldSize === 0n ? [] : await submission.proof(oldSize);
  return `old ${oldSize}\n${proof.map((hash) => `${encodeBase64(hash)}\n`).join("")}\n${submission.checkpoint}`;
};

const verifiedLines = async (
  verifier: NoteVerifier,
  checkpoint: string,
  lines: string,
): Promise<string | undefined> => {
  const opened = await openNote({
    message: new TextEncoder().encode(`${noteText(checkpoint)}\n${lines}`),
    verifiers: [verifier],
  });
  return opened.ok
    ? opened.value.verifiedSignatures.map(({ name, base64 }) => `— ${name} ${base64}\n`).join("")
    : undefined;
};

const DEFAULT_MAX_REPLY_BYTES = 256 * 1024;

export const createWitnessClient = ({
  url,
  verifier,
  fetch: fetchImpl = (input, init) => globalThis.fetch(input, init),
  maxReplyBytes = DEFAULT_MAX_REPLY_BYTES,
}: {
  readonly url: string;
  readonly verifier: NoteVerifier;
  readonly fetch?: typeof fetch | undefined;
  readonly maxReplyBytes?: number;
}): WitnessClient => {
  const endpointFor = (path: string): string => new URL(path, withTrailingSlash(url)).toString();
  const name = verifier.name;
  let knownSize = 0n;

  const post = async (path: string, body: string, signal: AbortSignal | undefined): Promise<Reply> => {
    const response = await fetchImpl(endpointFor(path), {
      method: "POST",
      body,
      redirect: "error",
      ...(signal === undefined ? {} : { signal }),
    }).catch((error: unknown) => new Error(messageOf(error)));
    if (response instanceof Error) {
      return { kind: "failed", error: `witness ${name} is unreachable: ${response.message}` };
    }
    if (response.status >= 300 && response.status < 400) {
      return { kind: "failed", error: `witness ${name} answered with a redirect (status ${response.status}), which it must not do` };
    }
    const reply = await readCapped(response.body, maxReplyBytes);
    return reply === undefined
      ? { kind: "failed", error: `witness ${name} sent a reply larger than ${maxReplyBytes} bytes` }
      : { kind: "reply", status: response.status, ok: response.ok, body: new TextDecoder().decode(reply) };
  };

  const attempt = async (oldSize: bigint, submission: CheckpointSubmission, signal: AbortSignal | undefined): Promise<Attempt> => {
    const reply = await post("add-checkpoint", await requestBody(oldSize, submission), signal);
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
    const lines = await verifiedLines(verifier, submission.checkpoint, result.lines);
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
