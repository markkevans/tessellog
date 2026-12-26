import { sha256 } from "@noble/hashes/sha2.js";
import { describe, expect, it } from "vitest";
import {
  consistencyProof,
  inclusionProof,
  integrate,
  isValidSubtree,
  leafHash,
  rootHash,
  subtreeConsistencyProof,
  subtreeConsistencyProofFromTiles,
  tilePath,
  toHex,
  verifySubtreeConsistency,
  type TileAddress,
} from "../src/index.js";

const TORCHWOOD_LEAVES = 130;
const TORCHWOOD_ACCUMULATED_PROOFS = "10fa99b37bf9bf9ffa26b412fbd98bd75363256d0b75d61bc4538b9c9c5a0a74";

const torchwoodLeaves = (count: number): readonly Uint8Array[] => Array.from({ length: count }, (_, i) => leafHash(Uint8Array.of(i)));

const flip = (hash: Uint8Array): Uint8Array => Uint8Array.from(hash, (byte, i) => (i === 0 ? byte ^ 0xff : byte));

type Subtree = { readonly treeSize: number; readonly start: number; readonly end: number };

const validSubtreesUpTo = (maxSize: number): readonly Subtree[] =>
  Array.from({ length: maxSize + 1 }, (_, treeSize) =>
    Array.from({ length: treeSize + 1 }, (_, end) =>
      Array.from({ length: end + 1 }, (_, start) => ({ treeSize, start, end })).filter(({ start, end }) =>
        isValidSubtree({ start: BigInt(start), end: BigInt(end) }),
      ),
    ).flat(),
  ).flat();

const proofFor = (leaves: readonly Uint8Array[], { treeSize, start, end }: Subtree): readonly Uint8Array[] =>
  subtreeConsistencyProof({ leafHashes: leaves.slice(0, treeSize), start: BigInt(start), end: BigInt(end) });

type Case = Subtree & { readonly subtreeHash: Uint8Array; readonly root: Uint8Array; readonly proof: readonly Uint8Array[] };

const caseFor = (leaves: readonly Uint8Array[], subtree: Subtree): Case => ({
  ...subtree,
  subtreeHash: rootHash(leaves.slice(subtree.start, subtree.end)),
  root: rootHash(leaves.slice(0, subtree.treeSize)),
  proof: proofFor(leaves, subtree),
});

const checked = (known: Case, change: Partial<Parameters<typeof verifySubtreeConsistency>[0]> = {}) =>
  verifySubtreeConsistency({
    start: BigInt(known.start),
    end: BigInt(known.end),
    subtreeHash: known.subtreeHash,
    treeSize: BigInt(known.treeSize),
    rootHash: known.root,
    proof: known.proof,
    ...change,
  });

describe("valid subtrees (draft-ietf-plants-merkle-tree-certs §4)", () => {
  it.each([
    [0n, 1n, true],
    [4n, 8n, true],
    [8n, 13n, true],
    [0n, 13n, true],
    [2n, 4n, true],
    [6n, 8n, true],
    [2n, 6n, false],
    [5n, 13n, false],
    [1n, 7n, false],
    [7n, 9n, false],
    [0n, 0n, true],
    [5n, 5n, true],
    [5n, 3n, false],
    [-1n, 3n, false],
    [0n, 2n ** 62n, true],
  ])("[%i, %i) is valid: %s (torchwood's cases)", (start, end, valid) => {
    expect(isValidSubtree({ start, end })).toBe(valid);
  });

  it("allows subtrees beyond torchwood's int64 limit, up to the largest tlog size", () => {
    expect(isValidSubtree({ start: 2n ** 63n, end: 2n ** 64n - 1n })).toBe(true);
  });
});

describe("building subtree consistency proofs", () => {
  it(`builds the same proof as torchwood for every valid subtree of trees up to ${TORCHWOOD_LEAVES} leaves`, () => {
    const leaves = torchwoodLeaves(TORCHWOOD_LEAVES);
    const digest = validSubtreesUpTo(TORCHWOOD_LEAVES).reduce((hash, subtree) => {
      const hashes = proofFor(leaves, subtree).map((h) => ` ${toHex(h)}`);
      return hash.update(new TextEncoder().encode(`[${subtree.start}, ${subtree.end}) ${subtree.treeSize}${hashes.join("")}\n`));
    }, sha256.create());
    expect(toHex(digest.digest())).toBe(TORCHWOOD_ACCUMULATED_PROOFS);
  }, 60_000);

  it("gives a consistency proof for a subtree that starts at 0", () => {
    const leaves = torchwoodLeaves(13);
    expect(subtreeConsistencyProof({ leafHashes: leaves, start: 0n, end: 6n })).toEqual(consistencyProof({ leafHashes: leaves, oldSize: 6n }));
  });

  it("gives an inclusion proof for a subtree of one leaf", () => {
    const leaves = torchwoodLeaves(13);
    expect(subtreeConsistencyProof({ leafHashes: leaves, start: 9n, end: 10n })).toEqual(inclusionProof({ leafHashes: leaves, leafIndex: 9n }));
  });

  it.each([
    [2n, 6n, 16, "[2, 6) is not a valid subtree"],
    [0n, 17n, 16, "subtree [0, 17) is outside a tree of 16"],
    [17n, 17n, 16, "subtree [17, 17) is outside a tree of 16"],
  ])("refuses [%i, %i) in a tree of %i", (start, end, size, message) => {
    expect(() => subtreeConsistencyProof({ leafHashes: torchwoodLeaves(size), start, end })).toThrow(new RangeError(message));
  });
});

describe("verifying subtree consistency proofs", () => {
  const leaves = torchwoodLeaves(TORCHWOOD_LEAVES);
  const cases = validSubtreesUpTo(TORCHWOOD_LEAVES)
    .filter(({ treeSize }) => treeSize <= 17 || [31, 32, 33, 63, 64, 65, 127, 128, 129, 130].includes(treeSize))
    .map((subtree) => caseFor(leaves, subtree));
  const nonEmpty = cases.filter(({ start, end }) => start < end);
  const withProofs = nonEmpty.filter(({ proof }) => proof.length > 0);
  const emptyIn16 = caseFor(leaves, { treeSize: 16, start: 5, end: 5 });
  const in13 = caseFor(leaves, { treeSize: 13, start: 8, end: 12 });

  it("accepts every proof the builder makes", () => {
    expect(cases.filter((known) => !checked(known).ok)).toEqual([]);
  });

  it("refuses the wrong subtree hash", () => {
    expect(cases.filter((known) => checked(known, { subtreeHash: flip(known.subtreeHash) }).ok)).toEqual([]);
  });

  it("refuses the wrong tree root for a non-empty subtree", () => {
    expect(nonEmpty.filter((known) => checked(known, { rootHash: flip(known.root) }).ok)).toEqual([]);
  });

  it("accepts an empty subtree against any root, since every tree contains it", () => {
    expect(checked(emptyIn16, { rootHash: flip(emptyIn16.root) })).toEqual({ ok: true, value: undefined });
  });

  it("refuses a proof with any hash changed", () => {
    const accepted = withProofs.filter((known) =>
      known.proof.some((_, i) => checked(known, { proof: known.proof.map((hash, j) => (i === j ? flip(hash) : hash)) }).ok),
    );
    expect(accepted).toEqual([]);
  });

  it("refuses a proof with an extra hash", () => {
    expect(cases.filter((known) => checked(known, { proof: [...known.proof, new Uint8Array(32)] }).ok)).toEqual([]);
  });

  it("refuses a proof missing its last or first hash", () => {
    expect(withProofs.filter((known) => checked(known, { proof: known.proof.slice(0, -1) }).ok)).toEqual([]);
    expect(withProofs.filter((known) => checked(known, { proof: known.proof.slice(1) }).ok)).toEqual([]);
  });

  it("refuses an empty subtree whose hash is not the empty tree's", () => {
    expect(checked(emptyIn16, { subtreeHash: in13.subtreeHash })).toEqual({
      ok: false,
      error: "an empty subtree's hash must be the hash of the empty string",
    });
  });

  it("refuses an empty subtree with a non-empty proof", () => {
    expect(checked(emptyIn16, { proof: [emptyIn16.root] })).toEqual({
      ok: false,
      error: "an empty subtree's proof must be empty",
    });
  });

  it.each([
    [{ start: 2n, end: 6n, treeSize: 16n }, "[2, 6) is not a valid subtree"],
    [{ start: 0n, end: 16n, treeSize: 8n }, "subtree [0, 16) is outside a tree of 8"],
    [{ start: 17n, end: 17n, treeSize: 16n }, "subtree [17, 17) is outside a tree of 16"],
  ])("refuses %o", (bounds, error) => {
    expect(checked(in13, bounds)).toEqual({ ok: false, error });
  });

  it("refuses hashes that are not 32 bytes", () => {
    const [first = new Uint8Array(), ...rest] = in13.proof;
    expect(checked(in13, { proof: [first.slice(1), ...rest] })).toEqual({ ok: false, error: "proof hashes must be 32 bytes" });
  });

  it("names the mismatch when the proof doesn't lead to the root", () => {
    expect(checked(in13, { rootHash: in13.subtreeHash })).toEqual({
      ok: false,
      error: "calculated root does not match expected root",
    });
  });
});

const tileReaderFor = async (leafHashes: readonly Uint8Array[]) => {
  const { tiles } = await integrate({
    fromSize: 0n,
    leafHashes,
    readTile: async () => {
      throw new Error("an empty tree has no tiles");
    },
  });
  const store = new Map(tiles.map((tile) => [tilePath(tile), tile.hashes] as const));
  return async (address: TileAddress): Promise<Uint8Array> => {
    const hashes = store.get(tilePath(address));
    if (hashes === undefined) {
      throw new Error(`missing tile ${tilePath(address)}`);
    }
    return hashes;
  };
};

describe("building subtree consistency proofs from tiles", () => {
  it.each([
    [1, 0, 1],
    [3, 2, 3],
    [256, 128, 256],
    [257, 256, 257],
    [600, 256, 512],
    [600, 512, 600],
    [600, 0, 600],
    [600, 0, 513],
    [600, 384, 512],
    [513, 511, 512],
    [600, 100, 100],
  ])("matches the proof built from all leaves in a %i-leaf tree for [%i, %i)", async (size, start, end) => {
    const leafHashes = torchwoodLeaves(256).concat(torchwoodLeaves(256), torchwoodLeaves(256)).slice(0, size);
    const fromTiles = await subtreeConsistencyProofFromTiles({
      start: BigInt(start),
      end: BigInt(end),
      treeSize: BigInt(size),
      readTile: await tileReaderFor(leafHashes),
    });
    expect(fromTiles).toEqual(subtreeConsistencyProof({ leafHashes, start: BigInt(start), end: BigInt(end) }));
  });

  it("reaches into level-1 tiles for larger trees", async () => {
    const leafHashes = Array.from({ length: 70_000 }, (_, i) => leafHash(new TextEncoder().encode(`leaf ${i}`)));
    const fromTiles = await subtreeConsistencyProofFromTiles({
      start: 65_536n,
      end: 69_632n,
      treeSize: 70_000n,
      readTile: await tileReaderFor(leafHashes),
    });
    expect(fromTiles).toEqual(subtreeConsistencyProof({ leafHashes, start: 65_536n, end: 69_632n }));
  }, 20_000);

  it.each([
    [2n, 6n, 16n, "[2, 6) is not a valid subtree"],
    [0n, 17n, 16n, "subtree [0, 17) is outside a tree of 16"],
  ])("refuses [%i, %i) in a tree of %i", async (start, end, treeSize, message) => {
    await expect(
      subtreeConsistencyProofFromTiles({ start, end, treeSize, readTile: await tileReaderFor(torchwoodLeaves(16)) }),
    ).rejects.toThrow(new RangeError(message));
  });
});
