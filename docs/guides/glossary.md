# Glossary

*Part of [Understanding transparency logs](./transparency-logs.md).*

**Antispam.** Deduplication: a repeated entry resolves with the index it already has, instead of a new one. Layered and best-effort. [Antispam and deduplication](./antispam.md).

**Appender.** The tessellog component that adds entries to a log: batching, sequencing, integration and publication. `createAppender` in `@tessellog/appender`.

**Batch.** A group of entries sequenced together: up to 256 entries, or whatever arrives within 250 ms.

**C2SP.** The [Community Cryptography Specification Project](https://c2sp.org), which publishes the specifications tessellog implements: tlog-tiles, tlog-checkpoint, signed-note, tlog-cosignature, tlog-witness, tlog-policy, tlog-proof and static-ct-api.

**Checkpoint.** A signed statement of a log's origin, size and root hash. Proofs are checked against it. [Part 3](./checkpoints-and-keys.md).

**Client.** Code that reads a log and checks it before trusting anything in it. `createLogClient` in `@tessellog/client`.

**Consistency proof.** Hashes showing that a larger tree extends a smaller one unchanged, so the log only grew. [Part 2](./merkle-trees-and-proofs.md).

**Cosignature.** A witness's signature on a checkpoint, added alongside the log's own. Ed25519 (`0x04`) or ML-DSA-44 (`0x06`). [Part 3](./checkpoints-and-keys.md).

**Driver.** The storage behind a log: POSIX directories, AWS (S3 and DynamoDB), Cloudflare (R2 and D1), or any object store with a coordinator. [Choosing a storage driver](./drivers.md).

**Entry.** A record added to a log: any bytes, up to 65,535 bytes long (256 KiB in a static CT log). The log never interprets them.

**Entry bundle.** A file of up to 256 entries, published beside the level-0 tile for the same entries.

**Extension line.** An optional extra line in a checkpoint, after the root hash.

**Garbage collection.** Deleting partial tiles and bundles once the full version exists. [Operating a log](./operations.md#garbage-collection).

**Inclusion proof.** Hashes showing that an entry is in the tree at a given index. [Part 2](./merkle-trees-and-proofs.md).

**Integration.** Adding sequenced entries to the Merkle tree: hashing them, writing tiles and bundles, and advancing the tree state. [Part 6](./life-of-an-entry.md).

**Key ID.** The first 4 bytes of `SHA-256(name ‖ "\n" ‖ type ‖ public key)`. It identifies the key in a signature line.

**Leaf hash.** `SHA-256(0x00 ‖ entry)`: an entry's hash in the tree.

**Merkle tree.** A tree of hashes whose root commits to every entry and their order. [Part 2](./merkle-trees-and-proofs.md).

**ML-DSA-44.** A post-quantum signature algorithm (FIPS 204), recommended by C2SP for new witnesses.

**Monitor.** A process that reads every entry of a log, checking each new checkpoint is consistent with the last, and looking for entries that shouldn't be there. [Verifying and monitoring](./verifying.md#monitoring).

**Origin.** The first line of a checkpoint, naming the log.

**Partial tile.** A tile with fewer than 256 hashes, at the right edge of the tree. Each size has its own file name, such as `tile/0/001.p/17`.

**Personality.** The application built on a log. It decides what an entry is, who may add one, and how entries are validated. [Writing a personality](./personalities.md).

**Policy.** A witness policy ([C2SP tlog-policy](https://c2sp.org/tlog-policy)): which witnesses exist, and which combination of them (the **quorum**) must cosign. [Part 4](./witnesses-and-split-views.md).

**Publication.** Signing a checkpoint for the integrated tree, collecting cosignatures, and writing it. Only published entries can be proven. [Part 6](./life-of-an-entry.md).

**Pushback.** Refusing new entries while too many are waiting for integration: a `PushbackError`, or an HTTP 503. [Part 6](./life-of-an-entry.md#when-the-log-is-busy-pushback).

**Root hash.** The hash at the top of the Merkle tree. It commits to every entry.

**Sequencing.** Assigning a batch of entries durable, contiguous indices. [Part 6](./life-of-an-entry.md).

**Signed note.** Text followed by one or more signature lines ([C2SP signed-note](https://c2sp.org/signed-note)). Checkpoints are signed notes. [Part 3](./checkpoints-and-keys.md).

**Split view.** A log showing different histories to different people. Witnesses prevent it. [Part 4](./witnesses-and-split-views.md).

**Static CT.** The tile-based format of modern Certificate Transparency logs. [Static CT](./static-ct.md).

**Tile.** A file of up to 256 hashes from one level of the Merkle tree ([C2SP tlog-tiles](https://c2sp.org/tlog-tiles)). [Part 5](./tiles.md).

**tlog proof.** One file holding an entry's inclusion proof and a cosigned checkpoint, checkable offline ([C2SP tlog-proof](https://c2sp.org/tlog-proof), experimental). [Offline proofs](./verifying.md#offline-proofs-experimental).

**Transparency log.** An append-only, publicly checkable list of entries. [Part 1](./transparency-logs.md).

**Witness.** An independent service that cosigns a log's checkpoints, but only if each is consistent with the last it saw ([C2SP tlog-witness](https://c2sp.org/tlog-witness)). [Part 4](./witnesses-and-split-views.md).
