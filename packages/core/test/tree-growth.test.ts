import { describe, expect, it } from "vitest";
import { consistencyProof, leafHash, rootHash, verifyGrowth } from "../src/index.js";

const leaves = Array.from({ length: 5 }, (_, i) => leafHash(new TextEncoder().encode(`entry ${i}`)));
const treeOf = (size: number) => ({ size: BigInt(size), rootHash: rootHash(leaves.slice(0, size)) });
const GARBAGE_ROOT = new Uint8Array(32).fill(1);

describe("checking that a tree grew from an earlier one", () => {
  it("accepts a tree that grew, given a consistency proof", () => {
    expect(verifyGrowth({ older: treeOf(2), newer: treeOf(5), proof: consistencyProof({ leafHashes: leaves, oldSize: 2n }) })).toEqual({
      ok: true,
      value: undefined,
    });
  });

  it("accepts any tree grown from the empty tree, with no proof", () => {
    expect(verifyGrowth({ older: treeOf(0), newer: treeOf(5), proof: [] })).toEqual({ ok: true, value: undefined });
  });

  it("refuses a proof from the empty tree", () => {
    expect(verifyGrowth({ older: treeOf(0), newer: treeOf(5), proof: [leaves[0] ?? GARBAGE_ROOT] })).toEqual({
      ok: false,
      error: "no proof is needed from an old size of zero",
    });
  });

  it("refuses an older empty tree whose root is not the empty tree's", () => {
    expect(verifyGrowth({ older: { size: 0n, rootHash: GARBAGE_ROOT }, newer: treeOf(5), proof: [] })).toEqual({
      ok: false,
      error: "an empty checkpoint must have the empty root",
    });
  });

  it("refuses a newer empty tree whose root is not the empty tree's", () => {
    expect(verifyGrowth({ older: treeOf(0), newer: { size: 0n, rootHash: GARBAGE_ROOT }, proof: [] })).toEqual({
      ok: false,
      error: "an empty checkpoint must have the empty root",
    });
  });

  it("refuses a tree that is not an extension of the older one", () => {
    expect(verifyGrowth({ older: { size: 2n, rootHash: GARBAGE_ROOT }, newer: treeOf(5), proof: consistencyProof({ leafHashes: leaves, oldSize: 2n }) })).toEqual({
      ok: false,
      error: "calculated root does not match expected root",
    });
  });
});
