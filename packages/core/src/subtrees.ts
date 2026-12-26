import { sha256 } from "@noble/hashes/sha2.js";
import { bitLength, largestPowerOfTwoBelow } from "./bits.js";
import { equalBytes } from "./hex.js";
import { HASH_BYTES, nodeHash, rootHash, type Hashes } from "./merkle.js";
import { failure, success, type Result } from "./result.js";
import { subtreeHasher, type TileReader } from "./tile-hashes.js";

export type SubtreeBounds = {
  readonly start: bigint;
  readonly end: bigint;
};

type Hasher<T> = (start: bigint, end: bigint) => T;

const EMPTY_HASH = sha256(new Uint8Array());

const bitCeil = (n: bigint): bigint => 1n << BigInt(bitLength(n - 1n));

export const isValidSubtree = ({ start, end }: SubtreeBounds): boolean =>
  start >= 0n && end >= start && (start === end || start % bitCeil(end - start) === 0n);

const boundsProblem = ({ start, end }: SubtreeBounds, treeSize: bigint): string | undefined => {
  if (!isValidSubtree({ start, end })) {
    return `[${start}, ${end}) is not a valid subtree`;
  }
  return end > treeSize ? `subtree [${start}, ${end}) is outside a tree of ${treeSize}` : undefined;
};

const requireBounds = (bounds: SubtreeBounds, treeSize: bigint): void => {
  const problem = boundsProblem(bounds, treeSize);
  if (problem !== undefined) {
    throw new RangeError(problem);
  }
};

const proofFrom = (lo: bigint, hi: bigint, start: bigint, end: bigint, known: boolean, hash: Hasher<Uint8Array>): Hashes => {
  if (lo === start && hi === end) {
    return known ? [] : [hash(lo, hi)];
  }
  const middle = lo + largestPowerOfTwoBelow(hi - lo);
  if (end <= middle) {
    return [...proofFrom(lo, middle, start, end, known, hash), hash(middle, hi)];
  }
  if (start >= middle) {
    return [...proofFrom(middle, hi, start, end, known, hash), hash(lo, middle)];
  }
  return [...proofFrom(middle, hi, middle, end, false, hash), hash(lo, middle)];
};

const proofFromAsync = async (
  lo: bigint,
  hi: bigint,
  start: bigint,
  end: bigint,
  known: boolean,
  hash: Hasher<Promise<Uint8Array>>,
): Promise<Hashes> => {
  if (lo === start && hi === end) {
    return known ? [] : [await hash(lo, hi)];
  }
  const middle = lo + largestPowerOfTwoBelow(hi - lo);
  if (end <= middle) {
    return [...(await proofFromAsync(lo, middle, start, end, known, hash)), await hash(middle, hi)];
  }
  if (start >= middle) {
    return [...(await proofFromAsync(middle, hi, start, end, known, hash)), await hash(lo, middle)];
  }
  return [...(await proofFromAsync(middle, hi, middle, end, false, hash)), await hash(lo, middle)];
};

export const subtreeConsistencyProof = ({
  leafHashes,
  start,
  end,
}: SubtreeBounds & { readonly leafHashes: Hashes }): Hashes => {
  requireBounds({ start, end }, BigInt(leafHashes.length));
  return start === end
    ? []
    : proofFrom(0n, BigInt(leafHashes.length), start, end, true, (from, to) => rootHash(leafHashes.slice(Number(from), Number(to))));
};

export const subtreeConsistencyProofFromTiles = async ({
  start,
  end,
  treeSize,
  readTile,
}: SubtreeBounds & { readonly treeSize: bigint; readonly readTile: TileReader }): Promise<Hashes> => {
  requireBounds({ start, end }, treeSize);
  return start === end ? [] : proofFromAsync(0n, treeSize, start, end, true, subtreeHasher(treeSize, readTile));
};

type Implied = { readonly subtree: Uint8Array; readonly node: Uint8Array };

const PROOF_FAILED = "subtree consistency proof has the wrong number of hashes";

const run = (proof: Hashes, lo: bigint, hi: bigint, start: bigint, end: bigint, known: boolean, subtreeHash: Uint8Array): Result<Implied> => {
  if (lo === start && hi === end) {
    if (known) {
      return proof.length === 0 ? success({ subtree: subtreeHash, node: subtreeHash }) : failure(PROOF_FAILED);
    }
    const [only] = proof;
    return only !== undefined && proof.length === 1 ? success({ subtree: only, node: only }) : failure(PROOF_FAILED);
  }
  const sibling = proof.at(-1);
  if (sibling === undefined) {
    return failure(PROOF_FAILED);
  }
  const rest = proof.slice(0, -1);
  const middle = lo + largestPowerOfTwoBelow(hi - lo);
  if (end <= middle) {
    const inner = run(rest, lo, middle, start, end, known, subtreeHash);
    return inner.ok ? success({ subtree: inner.value.subtree, node: nodeHash(inner.value.node, sibling) }) : inner;
  }
  if (start >= middle) {
    const inner = run(rest, middle, hi, start, end, known, subtreeHash);
    return inner.ok ? success({ subtree: inner.value.subtree, node: nodeHash(sibling, inner.value.node) }) : inner;
  }
  const inner = run(rest, middle, hi, middle, end, false, subtreeHash);
  return inner.ok ? success({ subtree: nodeHash(sibling, inner.value.subtree), node: nodeHash(sibling, inner.value.node) }) : inner;
};

export const verifySubtreeConsistency = ({
  start,
  end,
  subtreeHash,
  treeSize,
  rootHash: expectedRoot,
  proof,
}: SubtreeBounds & {
  readonly subtreeHash: Uint8Array;
  readonly treeSize: bigint;
  readonly rootHash: Uint8Array;
  readonly proof: Hashes;
}): Result<void> => {
  const problem = boundsProblem({ start, end }, treeSize);
  if (problem !== undefined) {
    return failure(problem);
  }
  if (proof.some((hash) => hash.length !== HASH_BYTES)) {
    return failure(`proof hashes must be ${HASH_BYTES} bytes`);
  }
  if (start === end) {
    if (!equalBytes(subtreeHash, EMPTY_HASH)) {
      return failure("an empty subtree's hash must be the hash of the empty string");
    }
    return proof.length === 0 ? success(undefined) : failure("an empty subtree's proof must be empty");
  }
  const implied = run(proof, 0n, treeSize, start, end, true, subtreeHash);
  if (!implied.ok) {
    return implied;
  }
  if (!equalBytes(implied.value.subtree, subtreeHash)) {
    return failure("calculated subtree hash does not match expected subtree hash");
  }
  return equalBytes(implied.value.node, expectedRoot) ? success(undefined) : failure("calculated root does not match expected root");
};
