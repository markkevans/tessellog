# 5. Tiles: logs as static files

*Understanding transparency logs, part 5 of 7. Previous: [Witnesses and split views](./witnesses-and-split-views.md). Next: [The life of an entry](./life-of-an-entry.md).*

Older transparency logs ran an API server that computed proofs on request, so every read hit the log's database. tessellog follows [C2SP tlog-tiles](https://c2sp.org/tlog-tiles) instead: the Merkle tree is cut into fixed-size pieces called **tiles** and published as plain files. Clients fetch the tiles they need and compute proofs themselves. Reading a log is then like reading a static website.

## Cutting the tree into tiles

A tile holds up to **256 hashes**, which covers 8 levels of the tree:
- **Level 0 tiles** hold leaf hashes, 256 per tile.
- **Level 1 tiles** hold the roots of full level-0 tiles, so each level-1 hash covers 256 entries, and a full level-1 tile covers 65,536.
- **Level 2 and up** continue the same way. A full level-*k* tile covers 256<sup>*k*+1</sup> entries.

The entries themselves are published alongside, in **entry bundles** of up to 256 entries, mirroring level 0.

![The tile layout of a log with 273 entries](./diagrams/tiles.svg)

For a log of 273 entries:

```text
checkpoint                 the signed checkpoint: size 273 and the root
tile/0/000                 leaf hashes 0–255: full
tile/0/001.p/17            leaf hashes 256–272: a partial tile of 17
tile/1/000.p/1             1 hash: the root of tile/0/000
tile/entries/000           entries 0–255: full
tile/entries/001.p/17      entries 256–272: partial
```

Tile indices are written in groups of three digits, so a large log stays a shallow directory tree. Tile 1,234,067 at level 0 is `tile/0/x001/x234/067`.

## Full tiles never change

A full tile can never change. Its 256 hashes are fixed by the entries under it, and the log is append-only. That makes tiles ideal for caching:
- **Full tiles and bundles** are served with `cache-control: public, max-age=31536000, immutable`: cache them for a year, anywhere.
- **Partial tiles** grow as the log grows. Each size gets a new file name (`.p/17`, `.p/18`, …), so even a partial tile is never rewritten in place. `@tessellog/http` caches them for an hour.
- **The checkpoint** is the only file that changes, and is served with `no-cache`.

So a log can sit in S3 or R2 behind a CDN, and the writer never handles a read.

## How a client proves an entry from tiles

To check entry 300 of a large log, a client:
1. reads `checkpoint` and checks its signatures;
2. works out which tiles hold the hashes on entry 300's proof path, a handful at most, mostly full and so already cached;
3. computes the proof from those tiles, and checks it against the checkpoint's root.

`client.proveInclusion`, `client.checkConsistency` and `client.entries` do all of this ([Verifying and monitoring](./verifying.md)). When the client streams entries, it checks whole bundles at a time against the level-0 tiles and the checkpoint, so every entry it hands back is proven.

## Garbage collection

Once a tile is full, its partial versions are obsolete. The appender deletes them, and the matching partial bundles, up to the published size. A client holding an old checkpoint that still names a deleted partial tile falls back to the full tile, so old checkpoints keep working. See [Operating a log](./operations.md#garbage-collection).

## Where the files live

A **storage driver** decides where tiles and bundles go: a directory (`driver-posix`), S3 with DynamoDB (`driver-aws`), R2 with D1 (`driver-cloudflare`), or any object store with a coordinator (`driver-object-store`). The tile layout is the same everywhere, so any tlog-tiles client can read any of them. See [Choosing a storage driver](./drivers.md).

Next: [what happens between `add` and a published, provable entry](./life-of-an-entry.md).
