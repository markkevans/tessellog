import {
  encodeBase64,
  isValidSubtree,
  noteText,
  openNote,
  parseCheckpoint,
  readCapped,
  rootHash,
  signNote,
  toHex,
  verifyConsistency,
  verifySubtreeConsistency,
  type Checkpoint,
  type CosignedSubtree,
  type NoteSigner,
  type NoteVerifier,
} from "@tessellog/core";
import { parseAddCheckpoint, type AddCheckpointRequest } from "./request.js";
import type { WitnessStore } from "./store.js";
import { parseSignSubtree, type SignSubtreeRequest } from "./subtree-request.js";

export type WitnessedLog = {
  readonly origin: string;
  readonly verifiers: readonly NoteVerifier[];
};

export type WitnessOptions = {
  readonly cosigners: readonly NoteSigner[];
  readonly logs: readonly WitnessedLog[];
  readonly store: WitnessStore;
  readonly onError?: (error: unknown) => void;
  readonly maxRequestBytes?: number;
};

const DEFAULT_MAX_REQUEST_BYTES = 1024 * 1024;

export type Witness = {
  readonly handle: (request: Request) => Promise<Response>;
};

const EMPTY_ROOT = toHex(rootHash([]));

const respond = (status: number, body: string, contentType = "text/plain; charset=utf-8"): Response =>
  new Response(body, { status, headers: { "content-type": contentType } });

const conflict = (size: bigint): Response => respond(409, `${size}\n`, "text/x.tlog.size");

const openSubmitted = async (
  request: AddCheckpointRequest,
  verifiers: readonly NoteVerifier[],
): Promise<{ readonly checkpoint: Checkpoint; readonly text: string } | Response> => {
  const opened = await openNote({ message: request.checkpoint, verifiers });
  if (!opened.ok) {
    return respond(opened.error === "malformed note" ? 400 : 403, opened.error);
  }
  const checkpoint = parseCheckpoint(opened.value.text);
  return checkpoint.ok ? { checkpoint: checkpoint.value, text: opened.value.text } : respond(400, checkpoint.error);
};

const inconsistency = (
  request: AddCheckpointRequest,
  checkpoint: Checkpoint,
  previousRoot: Uint8Array,
): string | undefined => {
  if (checkpoint.size === 0n && toHex(checkpoint.rootHash) !== EMPTY_ROOT) {
    return "an empty checkpoint must have the empty root";
  }
  if (request.oldSize === 0n) {
    return request.proof.length === 0 ? undefined : "no proof is needed from an old size of zero";
  }
  const verified = verifyConsistency({
    oldSize: request.oldSize,
    newSize: checkpoint.size,
    oldRoot: previousRoot,
    newRoot: checkpoint.rootHash,
    proof: request.proof,
  });
  return verified.ok ? undefined : verified.error;
};

const cosign = async (
  cosigners: readonly NoteSigner[],
  text: string,
  onError: (error: unknown) => void,
): Promise<Response> => {
  const signed = await signNote({ text, signers: cosigners });
  if (!signed.ok) {
    onError(new Error(`cannot cosign: ${signed.error}`));
    return respond(500, "internal error");
  }
  return respond(200, signed.value.slice(text.length + 1));
};

const addCheckpoint = async (
  { cosigners, logs, store, onError = console.error }: WitnessOptions,
  body: Uint8Array,
): Promise<Response> => {
  const request = parseAddCheckpoint(body);
  if (!request.ok) {
    return respond(400, request.error);
  }
  const log = logs.find(({ origin }) => origin === request.value.origin);
  if (log === undefined) {
    return respond(404, `unknown log ${request.value.origin}`);
  }
  const submitted = await openSubmitted(request.value, log.verifiers);
  if (submitted instanceof Response) {
    return submitted;
  }
  const { checkpoint, text } = submitted;
  if (request.value.oldSize > checkpoint.size) {
    return respond(400, "old size is larger than the checkpoint");
  }
  const previous = (await store.latest(log.origin)) ?? { size: 0n, rootHash: rootHash([]) };
  if (request.value.oldSize !== previous.size) {
    return conflict(previous.size);
  }
  const problem = inconsistency(request.value, checkpoint, previous.rootHash);
  if (problem !== undefined) {
    return respond(422, problem);
  }
  const advanced = await store.advance(log.origin, previous.size, checkpoint);
  if (!advanced) {
    return conflict((await store.latest(log.origin))?.size ?? 0n);
  }
  return cosign(cosigners, text, onError);
};

type SubtreeSigner = {
  readonly verifier: NoteVerifier;
  readonly signSubtree: (subtree: CosignedSubtree) => Promise<Uint8Array>;
};

const subtreeSigners = (cosigners: readonly NoteSigner[]): readonly SubtreeSigner[] =>
  cosigners.flatMap(({ verifier, signSubtree }) => (verifier === undefined || signSubtree === undefined ? [] : [{ verifier, signSubtree }]));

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
  signers: readonly SubtreeSigner[],
): Promise<{ readonly checkpoint: Checkpoint; readonly signer: SubtreeSigner } | Response> => {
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

const signSubtree = async ({ cosigners, logs }: WitnessOptions, body: Uint8Array): Promise<Response> => {
  const signers = subtreeSigners(cosigners);
  if (signers.length === 0) {
    return respond(501, "this witness has no key that can sign subtrees");
  }
  const request = parseSignSubtree(body);
  if (!request.ok) {
    return respond(400, request.error);
  }
  const witnessed = await openWitnessed(request.value, signers);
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

const ENDPOINTS = new Map([
  ["/add-checkpoint", addCheckpoint],
  ["/sign-subtree", signSubtree],
]);

const route = async (options: WitnessOptions, request: Request): Promise<Response> => {
  const path = new URL(request.url).pathname;
  const [name, endpoint] = [...ENDPOINTS].find(([suffix]) => path.endsWith(suffix)) ?? [];
  if (name === undefined || endpoint === undefined) {
    return respond(404, "not found");
  }
  if (request.method !== "POST") {
    return respond(405, `${name.slice(1)} requires POST`);
  }
  const limit = options.maxRequestBytes ?? DEFAULT_MAX_REQUEST_BYTES;
  const body = await readCapped(request.body, limit);
  return body === undefined ? respond(413, `request body is larger than ${limit} bytes`) : endpoint(options, body);
};

export const createWitness = (options: WitnessOptions): Witness => ({
  handle: async (request) => {
    try {
      return await route(options, request);
    } catch (error) {
      (options.onError ?? console.error)(error);
      return respond(500, "internal error\n");
    }
  },
});
