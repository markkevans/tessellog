import { encodeBase64, noteText, openNote, parseCheckpoint, type Checkpoint } from "@tessellog/core";
import { isValidSubtree, verifySubtreeConsistency, type SubtreeCosigner } from "@tessellog/core/experimental";
import type { WitnessedLog } from "./checkpoint-submission.js";
import { guarded, readCappedBody, respond } from "./responses.js";
import { parseSignSubtree, type SignSubtreeRequest } from "./subtree-request.js";

export type SubtreeSignerOptions = {
  readonly cosigners: readonly SubtreeCosigner[];
  readonly logs: readonly WitnessedLog[];
  readonly onError?: (error: unknown) => void;
  readonly maxRequestBytes?: number;
};

export type SubtreeSigner = {
  readonly handle: (request: Request) => Promise<Response>;
};

const signatureLines = (checkpoint: Uint8Array): number => {
  const note = new TextDecoder().decode(checkpoint);
  return note
    .slice(noteText(note).length + 1)
    .split("\n")
    .filter((line) => line !== "").length;
};

const ONE_SIGNATURE = "the checkpoint must carry exactly one signature, the witness's";

const openWitnessed = async (
  request: SignSubtreeRequest,
  signers: readonly SubtreeCosigner[],
): Promise<{ readonly checkpoint: Checkpoint; readonly signer: SubtreeCosigner } | Response> => {
  const opened = await openNote({ message: request.checkpoint, verifiers: signers.map(({ verifier }) => verifier) });
  if (!opened.ok) {
    if (opened.error === "malformed note" || signatureLines(request.checkpoint) !== 1) {
      return respond(400, opened.error === "malformed note" ? opened.error : ONE_SIGNATURE);
    }
    return respond(403, opened.error);
  }
  const [signature, ...others] = [...opened.value.verifiedSignatures, ...opened.value.unverifiedSignatures];
  const signer = signers.find(({ verifier }) => verifier.name === signature?.name && verifier.keyId === signature.keyId);
  if (signer === undefined || others.length > 0) {
    return respond(400, ONE_SIGNATURE);
  }
  const checkpoint = parseCheckpoint(opened.value.text);
  return checkpoint.ok ? { checkpoint: checkpoint.value, signer } : respond(400, checkpoint.error);
};

const subtreeProblem = ({ start, end }: SignSubtreeRequest, size: bigint): string | undefined => {
  if (!isValidSubtree({ start, end })) {
    return `[${start}, ${end}) is not a valid subtree`;
  }
  if (end > size) {
    return `subtree [${start}, ${end}) is outside a tree of ${size}`;
  }
  return start === end ? "an empty subtree can't be signed" : undefined;
};

const signSubtree = async ({ cosigners, logs }: SubtreeSignerOptions, body: Uint8Array): Promise<Response> => {
  const request = parseSignSubtree(body);
  if (!request.ok) {
    return respond(400, request.error);
  }
  const witnessed = await openWitnessed(request.value, cosigners);
  if (witnessed instanceof Response) {
    return witnessed;
  }
  const { checkpoint, signer } = witnessed;
  if (!logs.some(({ origin }) => origin === checkpoint.origin)) {
    return respond(404, `unknown log ${checkpoint.origin}`);
  }
  const problem = subtreeProblem(request.value, checkpoint.size);
  if (problem !== undefined) {
    return respond(400, problem);
  }
  const { start, end, hash, proof } = request.value;
  const verified = verifySubtreeConsistency({ start, end, subtreeHash: hash, treeSize: checkpoint.size, rootHash: checkpoint.rootHash, proof });
  if (!verified.ok) {
    return respond(422, verified.error);
  }
  return respond(200, `${encodeBase64(await signer.signSubtree({ origin: checkpoint.origin, start, end, hash }))}\n`);
};

const ENDPOINT = "/sign-subtree";

const route = async (options: SubtreeSignerOptions, request: Request): Promise<Response> => {
  if (!new URL(request.url).pathname.endsWith(ENDPOINT)) {
    return respond(404, "not found");
  }
  if (request.method !== "POST") {
    return respond(405, "sign-subtree requires POST");
  }
  const body = await readCappedBody(request, options.maxRequestBytes);
  return body instanceof Response ? body : signSubtree(options, body);
};

export const createSubtreeSigner = (options: SubtreeSignerOptions): SubtreeSigner => {
  if (options.cosigners.length === 0) {
    throw new RangeError("a subtree signer needs at least one ML-DSA-44 key");
  }
  return { handle: guarded((request) => route(options, request), options.onError) };
};
