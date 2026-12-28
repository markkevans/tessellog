import { concatBytes } from "@noble/hashes/utils.js";
import { decodeBase64, encodeBase64 } from "./base64.js";
import type { Checkpoint } from "./checkpoint.js";
import { HASH_BYTES, type Hashes } from "./merkle.js";
import { sameKey } from "./note-format.js";
import type { NoteVerifier } from "./note-keys.js";
import { describeCosigners, policySatisfied, type Policy } from "./policy.js";
import { verifyInclusion } from "./proofs.js";
import { failure, success, type Result } from "./result.js";
import { openCheckpoint } from "./signed-checkpoint.js";

export type TlogProof = {
  readonly index: bigint;
  readonly proof: Hashes;
  readonly checkpoint: Uint8Array;
  readonly extra?: Uint8Array | undefined;
};

export type TlogProofVerdict =
  | { readonly kind: "verified"; readonly index: bigint; readonly checkpoint: Checkpoint }
  | { readonly kind: "incomplete"; readonly error: string; readonly index: bigint; readonly checkpoint: Checkpoint }
  | { readonly kind: "failed"; readonly error: string };

const HEADER = "c2sp.org/tlog-proof@v1";
const EXTRA_PREFIX = "extra ";
const INDEX_PREFIX = "index ";
const NEWLINE = 0x0a;
const CARRIAGE_RETURN = 0x0d;
const INDEX_LIMIT = 2n ** 63n;
const CANONICAL_DECIMAL = /^(?:0|[1-9][0-9]*)$/;

const CARRIAGE_RETURN_ERROR = "tlog proof must not contain a carriage return";
const HEADER_ERROR = `tlog proof must start with a ${HEADER} line`;
const INDEX_LINE_ERROR = "tlog proof must have an index line";
const EXTRA_ERROR = "tlog proof extra data must be non-empty canonical base64";
const INDEX_VALUE_ERROR = "tlog proof index must be a decimal below 2^63 without leading zeros";
const HASH_ERROR = "tlog proof hashes must be canonical base64 of 32 bytes";
const BLANK_LINE_ERROR = "tlog proof must have a blank line before the checkpoint";
const CHECKPOINT_ERROR = "tlog proof must end with a checkpoint";
const MAX_HASHES = 63;
const TOO_MANY_HASHES_ERROR = `tlog proof must have at most ${MAX_HASHES} hashes`;

export const formatTlogProof = ({ index, proof, checkpoint, extra }: TlogProof): Uint8Array => {
  if (index < 0n || index >= INDEX_LIMIT) {
    throw new RangeError(`tlog proof index ${index} is outside 0 to 2^63 - 1`);
  }
  if (proof.length > MAX_HASHES) {
    throw new RangeError(TOO_MANY_HASHES_ERROR);
  }
  if (proof.some((hash) => hash.length !== HASH_BYTES)) {
    throw new RangeError(`tlog proof hashes must be ${HASH_BYTES} bytes`);
  }
  if (checkpoint.length === 0) {
    throw new RangeError("tlog proof checkpoint must not be empty");
  }
  const extraLines = extra === undefined || extra.length === 0 ? [] : [`${EXTRA_PREFIX}${encodeBase64(extra)}`];
  const lines = [HEADER, ...extraLines, `${INDEX_PREFIX}${index}`, ...proof.map(encodeBase64), ""];
  return concatBytes(new TextEncoder().encode(lines.map((line) => `${line}\n`).join("")), checkpoint);
};

type Line = { readonly text: string; readonly next: number };

const lineAt = (bytes: Uint8Array, start: number): Line | undefined => {
  const end = bytes.indexOf(NEWLINE, start);
  return end < 0 ? undefined : { text: new TextDecoder().decode(bytes.subarray(start, end)), next: end + 1 };
};

type ExtraAndIndexLine = { readonly extra?: Uint8Array; readonly indexLine: Line };

const readExtraAndIndexLine = (bytes: Uint8Array, start: number): Result<ExtraAndIndexLine> => {
  const line = lineAt(bytes, start);
  if (line === undefined) {
    return failure(INDEX_LINE_ERROR);
  }
  if (!line.text.startsWith(EXTRA_PREFIX)) {
    return success({ indexLine: line });
  }
  const encoded = line.text.slice(EXTRA_PREFIX.length);
  const extra = decodeBase64(encoded);
  if (encoded === "" || extra === undefined) {
    return failure(EXTRA_ERROR);
  }
  const indexLine = lineAt(bytes, line.next);
  return indexLine === undefined ? failure(INDEX_LINE_ERROR) : success({ extra, indexLine });
};

const readIndex = (line: string): Result<bigint> => {
  if (!line.startsWith(INDEX_PREFIX)) {
    return failure(INDEX_LINE_ERROR);
  }
  const digits = line.slice(INDEX_PREFIX.length);
  return CANONICAL_DECIMAL.test(digits) && BigInt(digits) < INDEX_LIMIT
    ? success(BigInt(digits))
    : failure(INDEX_VALUE_ERROR);
};

type ProofLines = { readonly proof: Hashes; readonly checkpointStart: number };

const isHash = (hash: Uint8Array | undefined): hash is Uint8Array => hash !== undefined && hash.length === HASH_BYTES;

const readProofLines = (bytes: Uint8Array, start: number): Result<ProofLines> => {
  const blank = bytes.findIndex((byte, i) => i >= start && byte === NEWLINE && (i === start || bytes[i - 1] === NEWLINE));
  if (blank < 0) {
    return failure(BLANK_LINE_ERROR);
  }
  const lines = blank === start ? [] : new TextDecoder().decode(bytes.subarray(start, blank - 1)).split("\n");
  if (lines.length > MAX_HASHES) {
    return failure(TOO_MANY_HASHES_ERROR);
  }
  const hashes = lines.map(decodeBase64);
  return hashes.every(isHash) ? success({ proof: hashes.filter(isHash), checkpointStart: blank + 1 }) : failure(HASH_ERROR);
};

export const parseTlogProof = (bytes: Uint8Array): Result<TlogProof> => {
  if (bytes.includes(CARRIAGE_RETURN)) {
    return failure(CARRIAGE_RETURN_ERROR);
  }
  const header = lineAt(bytes, 0);
  if (header === undefined || header.text !== HEADER) {
    return failure(HEADER_ERROR);
  }
  const extraAndIndex = readExtraAndIndexLine(bytes, header.next);
  if (!extraAndIndex.ok) {
    return extraAndIndex;
  }
  const { extra, indexLine } = extraAndIndex.value;
  const index = readIndex(indexLine.text);
  if (!index.ok) {
    return index;
  }
  const hashes = readProofLines(bytes, indexLine.next);
  if (!hashes.ok) {
    return hashes;
  }
  const checkpoint = bytes.slice(hashes.value.checkpointStart);
  if (checkpoint.length === 0) {
    return failure(CHECKPOINT_ERROR);
  }
  const proof = { index: index.value, proof: hashes.value.proof, checkpoint };
  return success(extra === undefined ? proof : { ...proof, extra });
};

export const verifyTlogProof = async ({
  proof,
  leafHash,
  origin,
  logVerifier,
  witnessPolicy,
}: {
  readonly proof: Uint8Array;
  readonly leafHash: Uint8Array;
  readonly origin: string;
  readonly logVerifier: NoteVerifier;
  readonly witnessPolicy?: Policy;
}): Promise<TlogProofVerdict> => {
  const parsed = parseTlogProof(proof);
  if (!parsed.ok) {
    return { kind: "failed", error: parsed.error };
  }
  const opened = await openCheckpoint({
    message: parsed.value.checkpoint,
    origin,
    logVerifier,
    otherVerifiers: witnessPolicy?.witnesses.map(({ verifier }) => verifier) ?? [],
  });
  if (!opened.ok) {
    return { kind: "failed", error: opened.error };
  }
  const { index } = parsed.value;
  const { checkpoint, note } = opened.value;
  const included = verifyInclusion({
    leafIndex: index,
    treeSize: checkpoint.size,
    leafHash,
    proof: parsed.value.proof,
    rootHash: checkpoint.rootHash,
  });
  if (!included.ok) {
    return { kind: "failed", error: `inclusion proof does not lead to the checkpoint: ${included.error}` };
  }
  const cosigners = note.verifiedSignatures.filter((signature) => !sameKey(signature, logVerifier));
  return witnessPolicy === undefined || policySatisfied(witnessPolicy, cosigners)
    ? { kind: "verified", index, checkpoint }
    : {
        kind: "incomplete",
        error: `checkpoint does not satisfy the witness policy: ${describeCosigners(cosigners)}`,
        index,
        checkpoint,
      };
};
