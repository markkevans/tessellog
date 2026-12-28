import { describe, expect, it } from "vitest";
import { verifyConsistency, verifyInclusion } from "../src/index.js";
import { consistencyProbes, inclusionProbes } from "./fixtures/merkle-vectors.js";
import { exampleSubtreeHash as subtreeHash } from "./fixtures/rfc6962-roots.js";

describe("verifying inclusion proofs (transparency-dev/merkle vectors)", () => {
  it("loads the full vector suite", () => {
    expect(inclusionProbes).toHaveLength(98);
  });

  it.each(inclusionProbes)("$file", ({ probe }) => {
    const result = verifyInclusion({
      leafIndex: probe.leafIdx,
      treeSize: probe.treeSize,
      leafHash: probe.leafHash,
      proof: probe.proof,
      rootHash: probe.root,
    });
    expect({ desc: probe.desc, verified: result.ok }).toEqual({
      desc: probe.desc,
      verified: !probe.wantErr,
    });
  });

  it("names a leaf index equal to the tree size as beyond the tree", () => {
    expect(
      verifyInclusion({ leafIndex: 8n, treeSize: 8n, leafHash: subtreeHash(0, 1), proof: [], rootHash: subtreeHash(0, 8) }),
    ).toEqual({ ok: false, error: "leaf index 8 is beyond tree size 8" });
  });

  it("names a leaf hash of the wrong length", () => {
    expect(
      verifyInclusion({ leafIndex: 0n, treeSize: 1n, leafHash: new Uint8Array(31), proof: [], rootHash: subtreeHash(0, 1) }),
    ).toEqual({ ok: false, error: "leaf hash must be 32 bytes" });
  });

  it("names a negative leaf index", () => {
    expect(
      verifyInclusion({ leafIndex: -1n, treeSize: 8n, leafHash: subtreeHash(0, 1), proof: [], rootHash: subtreeHash(0, 8) }),
    ).toEqual({ ok: false, error: "leaf index -1 must not be negative" });
  });

  it("names a proof hash of the wrong length", () => {
    expect(
      verifyInclusion({ leafIndex: 4n, treeSize: 6n, leafHash: subtreeHash(4, 5), proof: [subtreeHash(5, 6), new Uint8Array(33)], rootHash: subtreeHash(0, 6) }),
    ).toEqual({ ok: false, error: "proof hashes must be 32 bytes" });
  });

  it("names the RFC 6962 path length when a proof for leaf 4 of 6 is short", () => {
    expect(
      verifyInclusion({ leafIndex: 4n, treeSize: 6n, leafHash: subtreeHash(4, 5), proof: [subtreeHash(5, 6)], rootHash: subtreeHash(0, 6) }),
    ).toEqual({ ok: false, error: "inclusion proof has 1 hashes, want 2" });
  });

  it("accepts the RFC 6962 path for leaf 4 of 6", () => {
    expect(
      verifyInclusion({ leafIndex: 4n, treeSize: 6n, leafHash: subtreeHash(4, 5), proof: [subtreeHash(5, 6), subtreeHash(0, 4)], rootHash: subtreeHash(0, 6) }),
    ).toEqual({ ok: true, value: undefined });
  });
});

describe("verifying consistency proofs (transparency-dev/merkle vectors)", () => {
  it("loads the full vector suite", () => {
    expect(consistencyProbes).toHaveLength(98);
  });

  it.each(consistencyProbes)("$file", ({ probe }) => {
    const result = verifyConsistency({
      oldSize: probe.size1,
      newSize: probe.size2,
      oldRoot: probe.root1,
      newRoot: probe.root2,
      proof: probe.proof,
    });
    expect({ desc: probe.desc, verified: result.ok }).toEqual({
      desc: probe.desc,
      verified: !probe.wantErr,
    });
  });
});

describe("verifying consistency between trees of non-power-of-two size", () => {
  const proofFromSixToEight = (): readonly Uint8Array[] => [
    subtreeHash(4, 6),
    subtreeHash(6, 8),
    subtreeHash(0, 4),
  ];

  it("accepts the RFC 6962 proof that a 6-leaf tree is a prefix of an 8-leaf tree", () => {
    expect(
      verifyConsistency({
        oldSize: 6n,
        newSize: 8n,
        oldRoot: subtreeHash(0, 6),
        newRoot: subtreeHash(0, 8),
        proof: proofFromSixToEight(),
      }).ok,
    ).toBe(true);
  });

  it("accepts the RFC 6962 example proof that a 3-leaf tree is a prefix of an 8-leaf tree", () => {
    expect(
      verifyConsistency({
        oldSize: 3n,
        newSize: 8n,
        oldRoot: subtreeHash(0, 3),
        newRoot: subtreeHash(0, 8),
        proof: [subtreeHash(2, 3), subtreeHash(3, 4), subtreeHash(0, 2), subtreeHash(4, 8)],
      }).ok,
    ).toBe(true);
  });

  it("rejects that proof when the old root is not the 6-leaf root", () => {
    expect(
      verifyConsistency({
        oldSize: 6n,
        newSize: 8n,
        oldRoot: subtreeHash(0, 5),
        newRoot: subtreeHash(0, 8),
        proof: proofFromSixToEight(),
      }),
    ).toEqual({ ok: false, error: "calculated old root does not match expected old root" });
  });
});

describe("naming why a consistency proof fails", () => {
  it.each([
    ["a shrinking tree", 4n, 3n, [], "new size 3 is smaller than old size 4"],
    ["an empty old tree", 0n, 3n, [], "a consistency proof from an empty tree is meaningless"],
    ["equal sizes with a proof", 3n, 3n, [subtreeHash(0, 1)], "sizes are equal but the proof is not empty"],
    ["a short proof from 6 to 8", 6n, 8n, [subtreeHash(4, 6), subtreeHash(6, 8)], "consistency proof has 2 hashes, want 3"],
    ["a negative old size", -1n, 3n, [], "old size -1 must not be negative"],
    ["a proof hash of the wrong length", 6n, 8n, [subtreeHash(4, 6), new Uint8Array(31), subtreeHash(0, 4)], "proof hashes must be 32 bytes"],
  ])("%s", (_, oldSize, newSize, proof, error) => {
    expect(
      verifyConsistency({ oldSize, newSize, oldRoot: subtreeHash(0, 3), newRoot: subtreeHash(0, 3), proof }),
    ).toEqual({ ok: false, error });
  });
});
