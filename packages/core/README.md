# @tessellog/core

[Documentation](https://markkevans.github.io/tessellog/) · [API reference](https://markkevans.github.io/tessellog/api/@tessellog/core/)

Part of [tessellog](https://markkevans.github.io/tessellog/), a TypeScript library for transparency logs. New to transparency logs? Start with the [Overview](https://markkevans.github.io/tessellog/guides/concepts).

The shared building blocks the other tessellog packages use:
- hashing records into a Merkle tree, the structure that lets a log prove things ([RFC 6962](https://www.rfc-editor.org/rfc/rfc6962));
- the file layout readers download ([C2SP tlog-tiles](https://c2sp.org/tlog-tiles));
- signed notes and checkpoints, the log's signed summaries;
- inclusion and consistency proofs;
- keys, witness countersignatures (*cosignatures*) and witness policies.

It never reads files or uses the network itself, so it runs anywhere: Node, Deno, Bun, Cloudflare Workers and browsers. Functions that check outside data return a [`Result`](https://markkevans.github.io/tessellog/guides/concepts#conventions-in-the-api) instead of throwing.

```sh
npm install @tessellog/core
```

Most applications use `@tessellog/appender` and `@tessellog/client`, which are built on this package. Use `core` directly to work with proofs, tiles or notes yourself:

<!-- snippet: core/proofs.ts -->
```ts
import { formatCheckpoint, inclusionProof, leafHash, rootHash, tilePath, verifyInclusion } from "@tessellog/core";

const leaves = ["a", "b", "c", "d", "e"].map((text) => leafHash(new TextEncoder().encode(text)));
const root = rootHash(leaves);

const proof = inclusionProof({ leafHashes: leaves, leafIndex: 3n });
const verified = verifyInclusion({ leafIndex: 3n, treeSize: 5n, leafHash: leaves[3] ?? new Uint8Array(), proof, rootHash: root });
if (!verified.ok) throw new Error(verified.error);
console.log("entry 3 is in the tree");

console.log(formatCheckpoint({ origin: "example.com/my-log", size: 5n, rootHash: root, extensions: [] }));
console.log(tilePath({ level: 0, index: 1234067n, width: 8 }));
```

## API

| Area | Exports |
|---|---|
| Hashing | `leafHash`, `nodeHash`, `rootHash`, `HASH_BYTES` |
| Proofs | `inclusionProof`, `consistencyProof` (from leaves), `inclusionProofFromTiles`, `consistencyProofFromTiles`, `verifyInclusion`, `verifyConsistency` |
| Tiles | `tilePath`, `entriesPath`, `tileLayout`, `TILE_WIDTH`, `encodeBundle`, `decodeBundle`, `integrate`, plus the garbage-collection helpers `tilesFilledBetween`, `partialPathsOf` and `partialPrefixesOf` |
| Keys | `generateNoteKey`, `generateCosignerKey` (Ed25519 or ML-DSA-44 witnesses), `parseSignerKey`, `parseVerifierKey`, `parseCosignerKey`, `parseCosignerVerifierKey`, `cosignatureVerifierKeyFrom`, `createRFC6962Signer`, `parseRFC6962VerifierKey`, `rfc6962VerifierKey`, `p256PublicKeyInfo` |
| Notes and checkpoints | `signNote`, `openNote`, `formatCheckpoint`, `parseCheckpoint`, `openCheckpoint` |
| Witness policies | `parsePolicy`, `policySatisfied`, `describeCosigners` |
| Subtree cosignatures (experimental) | `parseSubtreeCosignerKey` and `parseSubtreeVerifierKey`, from `@tessellog/core/experimental`, give an ML-DSA-44 witness key's `signSubtree` and `verifySubtree`, for [c2sp.org/tlog-cosignature](https://c2sp.org/tlog-cosignature) subtree cosignatures (timestamp zero). Ed25519 keys can't sign subtrees and are refused. |
| Subtree consistency proofs (experimental) | From `@tessellog/core/experimental`: `isValidSubtree`, `subtreeConsistencyProof` (from leaves), `subtreeConsistencyProofFromTiles`, `verifySubtreeConsistency`, from draft-ietf-plants-merkle-tree-certs §4, used by tlog-mirror and witness subtree signing. The draft may change, so these may change in a minor release. |
| Offline proofs (experimental) | From `@tessellog/core/experimental`: `formatTlogProof`, `parseTlogProof`, `verifyTlogProof`, for [C2SP tlog-proof](https://c2sp.org/tlog-proof). The spec is a draft, so these may change in a minor release. |
| Utilities | `Result`, `encodeBase64`, `decodeBase64`, `toHex` |

Anything that parses untrusted input returns a `Result<T>`: either `{ ok: true, value }` or `{ ok: false, error }`. `success(value)` and `failure(error)` build one. Indices and sizes are `bigint`.

Guides: [concepts](https://github.com/markkevans/tessellog/blob/main/docs/guides/concepts.md) and [keys and signing](https://github.com/markkevans/tessellog/blob/main/docs/guides/keys-and-signing.md).

## Licence

Apache-2.0. Part of [tessellog](https://github.com/markkevans/tessellog), a TypeScript port of [Tessera](https://github.com/transparency-dev/tessera). See NOTICE for attribution.
