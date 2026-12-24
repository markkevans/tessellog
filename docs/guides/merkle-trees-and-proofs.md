# 2. Merkle trees and proofs

*Understanding transparency logs, part 2 of 7. Previous: [What a transparency log is for](./transparency-logs.md). Next: [Checkpoints, notes and keys](./checkpoints-and-keys.md).*

A transparency log can hold billions of entries. Even so, you can check that one entry is in it, or that it has only grown, by downloading a few hundred bytes. A **Merkle tree** makes this possible. It's a tree of hashes, defined by [RFC 6962](https://www.rfc-editor.org/rfc/rfc6962#section-2.1).

## Hashes

A **hash** is a short fingerprint of some data, always the same size. tessellog uses SHA-256, which turns any amount of data into 32 bytes. Two properties make it useful:
- if even one bit of the data changes, the hash changes completely;
- nobody can find two different pieces of data with the same hash, or work backwards from a hash to the data.

So if you know an entry's hash, you can tell whether an entry someone shows you is the same one. Below, `SHA-256(…)` means "the hash of", and `‖` means "joined together, one after the other".

## Building the tree

Each entry is hashed into a **leaf hash**. Pairs of hashes are then hashed together, level by level, until one hash is left at the top. That hash is the **root hash**. The rules are:
- a leaf hash is `SHA-256(0x00 ‖ entry)`;
- each hash above the leaves is `SHA-256(0x01 ‖ left ‖ right)`, the hash of the two hashes below it. These are called *interior nodes*.

The different first bytes (`0x00` and `0x01`) stop an attacker passing off an interior node as an entry. The number of entries won't always be a power of two. When it isn't, the tree splits at the largest power of two smaller than the size. A tree of 5 is a full tree of 4 plus one more entry. The empty tree's root is the SHA-256 of nothing: `e3b0c442…b855`.

The root depends on every entry and on their order. If you change, remove, insert or reorder anything, the root changes. A [checkpoint](./checkpoints-and-keys.md) signs a size and a root, so it commits the log to exactly one list of entries.

In tessellog, `leafHash`, `nodeHash` and `rootHash` in `@tessellog/core` do this. The appender does it for you as entries arrive.

## Inclusion proofs: "this entry is in the log"

To prove that an entry is in the tree, the log gives you some of the hashes along the way. Picture the path from the entry's leaf up to the root. Each node on it has a neighbour that shares its parent. That neighbour is called its **sibling**. The log gives you the sibling of each node on the path. With them you can recompute the root yourself and compare it with the root in a signed checkpoint.

![An inclusion proof for entry 5 in a tree of 8 entries](./diagrams/inclusion-proof.svg)

Here `[a,b)` names the node that covers entries `a` to `b−1`. For entry 5 of 8, the proof is three hashes: `h4`, `[6,8)` and `[0,4)`. From the entry you compute `h5`, then `[4,6)`, `[4,8)` and the root. If the root matches the checkpoint, the entry is in the log at index 5. Had the entry been altered by even one bit, the recomputed root would differ.

A proof has about log₂(*n*) hashes. A log of a billion entries needs 30 of them, which is under a kilobyte.

## Consistency proofs: "the log only grew"

You might remember an old checkpoint when the log shows you a new one. You want to know that the new one extends the old. The first *m* entries must still be there, unchanged and in the same order. A **consistency proof** shows this.

![A consistency proof from a tree of 5 entries to a tree of 8](./diagrams/consistency-proof.svg)

From the tree of 5 to the tree of 8, the proof is four hashes: `h4`, `h5`, `[6,8)` and `[0,4)`. The old root is `H([0,4), h4)`, built from two of them. The new root is built from all four, including the same `[0,4)` and `h4`. Both recomputed roots must match their checkpoints, and that only happens if the new tree was built on top of the old one. Rewriting even one early entry changes `[0,4)` or `h4`, and the proof fails.

A log that rewrites history or deletes an entry can't produce a consistency proof from any checkpoint it signed before the change. Anyone holding one of those older checkpoints can catch it.

## Try it

This code builds a tree of 8 entries and proves entry 5 is in it. It then proves the tree extends the tree of 5. Finally, it shows that an altered entry and a rewritten history are both refused.

<!-- snippet: understanding/proofs.ts -->
```ts
import { consistencyProof, inclusionProof, leafHash, rootHash, verifyConsistency, verifyInclusion } from "@tessellog/core";

const entries = Array.from({ length: 8 }, (_, i) => new TextEncoder().encode(`entry ${i}`));
const leaves = entries.map(leafHash);
const root = rootHash(leaves);

const proof = inclusionProof({ leafHashes: leaves, leafIndex: 5n });
console.log(`proving entry 5 takes ${proof.length} hashes`);

const included = verifyInclusion({ leafIndex: 5n, treeSize: 8n, leafHash: leafHash(entries[5] ?? new Uint8Array()), proof, rootHash: root });
if (!included.ok) throw new Error(included.error);

const altered = verifyInclusion({ leafIndex: 5n, treeSize: 8n, leafHash: leafHash(new TextEncoder().encode("entry 5, altered")), proof, rootHash: root });
if (altered.ok) throw new Error("an altered entry must not verify");

const oldRoot = rootHash(leaves.slice(0, 5));
const extends5 = consistencyProof({ leafHashes: leaves, oldSize: 5n });
const consistent = verifyConsistency({ oldSize: 5n, newSize: 8n, oldRoot, newRoot: root, proof: extends5 });
if (!consistent.ok) throw new Error(consistent.error);

const rewritten = rootHash([...leaves.slice(0, 2), leafHash(new TextEncoder().encode("entry 2, rewritten")), ...leaves.slice(3)]);
const forked = verifyConsistency({ oldSize: 5n, newSize: 8n, oldRoot, newRoot: rewritten, proof: extends5 });
if (forked.ok) throw new Error("a rewritten history must not be consistent");

console.log("entry 5 is in the tree, and the tree of 8 extends the tree of 5");
```

In practice you'll rarely build proofs from leaves. The client builds them from the log's tiles and reads only the hashes it needs ([part 5](./tiles.md)). `client.proveInclusion` and `client.checkConsistency` do the whole check for you ([Verifying and monitoring](./verifying.md)).

## What proofs don't tell you

A proof is only as good as the root you check it against. An inclusion proof shows the entry is in the tree with that root. It doesn't show that this root is the one everyone else sees. A log could sign two different trees, one for you and one for everyone else, and give each a valid proof. Signed checkpoints ([part 3](./checkpoints-and-keys.md)) tie the log to a root. Witnesses ([part 4](./witnesses-and-split-views.md)) make sure there is only one.

Next: [checkpoints, notes and keys](./checkpoints-and-keys.md).
