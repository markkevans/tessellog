# Glossary

*Part of [Understanding transparency logs](./transparency-logs.md).*

These are the terms used in the docs, in plain English and in alphabetical order. Each one links to the page that explains it in full.

**Antispam.** Spotting a record that's already in the log, so it isn't added twice. A repeat gets back the position it already has. It's best-effort, so it catches most repeats but not all of them. [Antispam and deduplication](./antispam.md).

**Append-only.** Something you can only add to. Nothing in it can be changed or removed.

**Appender.** The part of tessellog that adds entries to a log (`createAppender` in `@tessellog/appender`). It gives them positions, builds the tree and publishes checkpoints.

**Base64 and hex.** Two ways of writing binary data as ordinary text. Hex uses the digits 0–9 and the letters a–f. Base64 is shorter. It uses letters, digits, `+` and `/`.

**Batch.** A group of records given their positions together, for efficiency. See [Operating a log](./operations.md#tuning) for the sizes.

**C2SP.** The [Community Cryptography Specification Project](https://c2sp.org). It publishes the open standards tessellog follows: tlog-tiles, tlog-checkpoint, signed-note, tlog-cosignature, tlog-witness, tlog-policy, tlog-proof and static-ct-api.

**CDN (content delivery network).** A service with servers around the world that keep copies of your files. People then download them quickly from somewhere nearby. Cloudflare and Amazon CloudFront are examples.

**Certificate Transparency (CT).** The system of public logs that record every certificate websites use for HTTPS. If a certificate is issued wrongly for someone's site, it can be found. [Static CT](./static-ct.md).

**Checkpoint.** A short signed statement of a log's current state. It gives the log's name, its size and its root hash. You check every proof against one. [Part 3](./checkpoints-and-keys.md).

**Client.** Code that reads a log and checks it before trusting anything in it (`createLogClient` in `@tessellog/client`).

**Commitment.** A hash of a record that you can publish without revealing the record. Later you can show the record, and anyone can check it matches the hash you published. A random **salt** added to the record stops people guessing it. [Logging sensitive data](./sensitive-data.md).

**Compare-and-swap.** An update that only goes ahead if nothing has changed since you last looked. For example, "set the size to 300, but only if it's still 256". It stops two programs overwriting each other's work.

**Consistency proof.** A few hashes that show a larger version of a log still contains the smaller version unchanged, so the log only grew. [Part 2](./merkle-trees-and-proofs.md).

**Coordinator.** The small database in the object-store driver. It hands out positions, records the tree's current size and holds the writer's lease. The files themselves go to file storage. [Choosing a storage driver](./drivers.md).

**CORS (cross-origin resource sharing).** The rule a web server uses to say which other websites' pages may read its files. A log's public files should allow every site, so pages anywhere can check the log. Here *origin* means a website's address, not a log's name. [Checking records in the browser](./browser.md).

**Cosignature.** A witness's signature on a checkpoint, alongside the log's own signature. A witness is said to *cosign*, or countersign, the checkpoint. [Part 4](./witnesses-and-split-views.md).

**Driver.** The part that decides where a log is stored. That can be a folder on disk, AWS (S3 and DynamoDB), Cloudflare (R2 and D1) or your own storage. [Choosing a storage driver](./drivers.md).

**Durable.** Stored safely, so it survives a crash or restart.

**ECDSA P-256.** A widely used kind of digital signature. Certificate Transparency logs sign with it. [Part 3](./checkpoints-and-keys.md).

**Ed25519.** A fast, widely used kind of digital signature. Logs sign their checkpoints with it, and witnesses can too. [Part 3](./checkpoints-and-keys.md).

**Entry.** A record added to a log. It can be any bytes, up to 65,535 bytes long (256 KiB in a Certificate Transparency log). The log never looks inside it.

**Entry bundle.** A file holding up to 256 entries in a row. Readers download bundles to get the entries themselves. [Part 5](./tiles.md).

**Extension line.** An optional extra line in a checkpoint, after the root hash. Some applications use it to add information.

**Fetch-style handler.** A function that takes a web request (a `Request`) and returns a response (a `Response`). It's the standard way to write a web server in Deno, Bun, Cloudflare Workers and modern Node.

**Fork.** Two versions of a log that disagree about its history. A consistency proof between them fails. See also **split view**.

**Garbage collection.** Deleting temporary files once they're no longer needed. In a log, these are the partial tiles and bundles that full ones have replaced. [Operating a log](./operations.md#garbage-collection).

**Hash.** A short, fixed-size fingerprint of some data, made by a hash function. tessellog uses **SHA-256**, whose fingerprints are 32 bytes. Change one bit of the data and the fingerprint changes completely. Nobody can find two different pieces of data with the same fingerprint. [Part 2](./merkle-trees-and-proofs.md).

**Inclusion proof.** A few hashes that show a record is in a log at a given position. [Part 2](./merkle-trees-and-proofs.md).

**Index.** A record's position in the log, counting from 0. Once given, it never changes.

**Integration.** Adding records that already have positions into the log's tree. That means hashing them, writing tiles and bundles, and updating the tree's size and root hash. [Part 6](./life-of-an-entry.md).

**Key ID.** A 4-byte label worked out from a key. It says which key made a signature. It's the start of the SHA-256 hash of the key's name, its type and the key itself.

**Key pair.** Two matching keys. The private one makes signatures and is called the **signer key**. The public one checks them and is called the **verifier key**. [Part 3](./checkpoints-and-keys.md#keys).

**KMS and HSM.** A key management service (such as AWS KMS) and a hardware security module. Both keep private keys and sign with them, without ever revealing the key.

**Layout.** The rules for how a log's entries are stored and hashed. Ordinary logs use the tlog-tiles layout. Certificate Transparency logs use a different one, from `@tessellog/static-ct`.

**Leaf hash.** The hash of a single entry in the tree. It's SHA-256 of a zero byte followed by the entry. The zero byte stops entries being confused with the tree's other hashes.

**Lease.** A time-limited claim that only one program may write to a log. If that program crashes, its lease runs out and another can take over. [Choosing a storage driver](./drivers.md#one-writer-at-a-time).

**Manifest.** A list of files with the hash of each. A signed manifest says "these exact files are this release".

**Merkle tree.** A tree of hashes. Each pair of hashes is hashed together, level by level, up to a single root hash. That one hash depends on every entry and their order. [Part 2](./merkle-trees-and-proofs.md).

**Mirror.** A copy of a log's public files, served by someone else. Readers check everything, so you don't need to trust a mirror.

**ML-DSA-44.** A kind of digital signature designed to resist future quantum computers. That makes it *post-quantum*. It's standardised as FIPS 204, and it's recommended for new witnesses. [Part 3](./checkpoints-and-keys.md).

**Monitor.** A program that reads every entry of a log. It checks that each new checkpoint is consistent with the last, and looks for entries that shouldn't be there. [Verifying and monitoring](./verifying.md#monitoring).

**Object store.** File storage that keeps data by name, such as Amazon S3 or Cloudflare R2.

**Origin.** The name of a log. It's the first line of each of its checkpoints. By convention it looks like a web address you control, such as `example.com/my-log`. Don't confuse it with a website's origin in CORS.

**Partial tile.** A tile with fewer than 256 hashes, at the growing edge of the tree. A full tile replaces it once 256 hashes are available. [Part 5](./tiles.md).

**Personality.** Your application, built on the log. It decides what a record is, who may add one and how records are checked. [Writing a personality](./personalities.md).

**Policy.** A witness policy ([C2SP tlog-policy](https://c2sp.org/tlog-policy)). It's a short text file that lists which witnesses exist and which of them must countersign. [Part 4](./witnesses-and-split-views.md).

**POSIX.** The standard behind Unix-like systems such as Linux and macOS. The POSIX driver stores a log in an ordinary folder.

**Post-quantum.** Designed to stay secure even against a future quantum computer, which could break today's common signatures. See **ML-DSA-44**.

**Precertificate.** In Certificate Transparency, a draft of a certificate that's logged before the real certificate is issued.

**Private state.** The data that only a log's writer uses. It holds records not yet added to the tree, the tree's current size and the lease. Back it up, and never make it public. [Choosing a storage driver](./drivers.md).

**Publication.** Signing a checkpoint for the log's current tree, collecting witnesses' signatures and writing it out. Only published records can be proven. [Part 6](./life-of-an-entry.md).

**Pushback.** Refusing new records for a moment while too many are waiting to be added to the tree. You get a `PushbackError`, or an HTTP 503 response. [Part 6](./life-of-an-entry.md#when-the-log-is-busy-pushback).

**Quorum.** The minimum combination of witnesses that must countersign before a checkpoint is trusted, such as "two of these three". It's set in a **policy**. [Part 4](./witnesses-and-split-views.md).

**Result.** What tessellog's checking functions return instead of throwing. It's `{ ok: true, value }` when all is well, or `{ ok: false, error }` with the reason. [Overview](./concepts.md#conventions-in-the-api).

**Rollback.** A log or a witness going back to an earlier state, as if later records never existed. Consistency checks catch it.

**Root hash.** The single hash at the top of a Merkle tree. It depends on every entry and their order. [Part 2](./merkle-trees-and-proofs.md).

**SCT (signed certificate timestamp).** In Certificate Transparency, a log's signed promise to include a certificate. [Static CT](./static-ct.md).

**Sequencing.** Giving a batch of records their positions, one after another with no gaps, and storing them safely. [Part 6](./life-of-an-entry.md).

**Signature.** Data made with a private key that anyone can check with the matching public key. It proves who signed, and that the signed text hasn't changed.

**Signed note.** A short text followed by one or more signature lines ([C2SP signed-note](https://c2sp.org/signed-note)). Checkpoints are signed notes. [Part 3](./checkpoints-and-keys.md).

**Signer key.** The private half of a key pair, used to sign. Keep it secret. It's written in the form `PRIVATE+KEY+name+…`. [Part 3](./checkpoints-and-keys.md#keys).

**Split view.** A log showing different histories to different people. Witnesses prevent it, unless every witness in the quorum colludes. [Part 4](./witnesses-and-split-views.md).

**Static CT.** The file-based form of a Certificate Transparency log, defined by the static-ct-api standard. [Static CT](./static-ct.md).

**Tessera.** The Go library that tessellog is ported from. tessellog is also tested against it. [Tessera and Go](./tessera.md).

**Tile.** A file of up to 256 hashes from one level of the Merkle tree ([C2SP tlog-tiles](https://c2sp.org/tlog-tiles)). Readers download only the tiles they need. [Part 5](./tiles.md).

**tlog proof.** A single file holding a record's inclusion proof and a countersigned checkpoint. You can check it without a network connection. It's experimental ([C2SP tlog-proof](https://c2sp.org/tlog-proof)). [Offline proofs](./verifying.md#offline-proofs-experimental).

**Transparency log.** A public list of records that can only grow, and that anyone can check. You can check that a record is in it, that nothing was changed or removed, and that everyone sees the same list. [Part 1](./transparency-logs.md).

**Tree state.** A log's current size and root hash, as recorded in its private state. It only ever moves forward.

**Verifier key.** The public half of a key pair, used to check signatures. Give it to anyone who checks the log or witness. [Part 3](./checkpoints-and-keys.md#keys).

**Witness.** An independent service that countersigns a log's checkpoints. It does so only if each one shows the log has only grown since the last one it saw ([C2SP tlog-witness](https://c2sp.org/tlog-witness)). [Part 4](./witnesses-and-split-views.md).
