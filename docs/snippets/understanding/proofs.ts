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
