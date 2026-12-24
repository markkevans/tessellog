# Performance

This page gives you a feel for how fast tessellog is and how much space a log takes. Use the numbers for rough planning. Your own results will depend on your machine, your storage and how busy they are.

The figures come from `pnpm bench`, which you can run yourself from a clone of the repository. They were taken with Node 24 on an 8-core Apple M2 laptop with 24 GB of memory, while other programs were running. Repeated runs varied by 10–30%, so the numbers below are rounded. Every entry is 100 bytes.

## Adding entries

| Storage | Entries per second |
|---|---:|
| Memory driver | about 40,000 |
| A folder on disk (POSIX driver) | about 7,500 |
| A folder on disk, with antispam | about 7,500 |

These are for a program that calls `appender.add` directly and keeps thousands of entries in flight, as a busy service would. The appender groups entries into batches of up to 256, so a whole batch costs one write to disk. On disk, most of the time goes on writing files and waiting for them, and their folders, to be flushed to the disk. That is what lets an acknowledged entry survive a power cut.

Two numbers matter for latency. `add` resolves once the entry's position is safely stored. On a quiet log on disk that took about 11 ms, and under 20 ms for 99% of entries. The entry can be proven once the next checkpoint is published, so that delay depends on `checkpointInterval`. With a 100 ms interval it was about 100 ms. With the default of 10 seconds, expect up to 10 seconds. [Operating a log](./operations.md#tuning) explains the trade-offs.

## Adding entries over HTTP

`POST /add` in `@tessellog/http`, which `tessellog serve` uses, only replies once the entry is published. So each client that waits for its reply gets about one entry per checkpoint interval. With `tessellog serve`'s one-second interval, 100 clients sending at once added about 100 entries a second, and 400 clients about 400. Each add took about a second.

The server wasn't the limit in either case. To add entries faster over HTTP, send more requests at once or shorten the checkpoint interval. If your clients don't need to wait for publication, write your own handler that calls `appender.add` and replies straight away ([Writing a personality](./personalities.md)).

Witnesses add one round trip per checkpoint, to every witness the quorum needs, before the checkpoint is published ([Witnessing](./witnessing.md)).

## Checking entries

These were measured on a log of one million entries, held in memory so the figures show the cost of the checks rather than the network.

| Check | Time |
|---|---:|
| Prove one entry is in the log (`proveInclusion`) | about 1–1.5 ms |
| Check the log only grew from 500,000 to 1,000,000 entries (`checkConsistency`) | about 1.1–1.3 ms |
| Check an offline proof, with no network (`verifyTlogProof`) | about 2 ms |
| Stream every entry, proving each one (`entries`) | about 110,000–125,000 entries per second |

Most of a proof's time goes on hashing. Tiles store only some levels of the tree, so the client rebuilds a few hundred hashes from each tile it reads. Checking an offline proof also checks the log's signature, which accounts for most of its 2 ms. Over a network, the time to fetch a handful of tiles will usually matter more than any of these.

An offline proof for this log was 1,124 bytes and held 20 hashes. A proof grows by one hash each time the log doubles in size, so a log of a billion entries needs about 30.

## Storage

A log of 100,000 entries of 100 bytes took 13.6 MB on disk, about 136 bytes per entry:

| Part | Size | Files |
|---|---:|---:|
| Entry bundles | 10.2 MB | 391 |
| Tiles of hashes | 3.4 MB | 464 |
| Private state (`.state`) | 0.02 MB | 3 |

Each entry costs its own size plus 2 bytes in a bundle, and about 34 bytes of hashes in the tiles. A full bundle holds 256 entries, so 100,000 entries need 391 bundle files. Partial tiles at the edge of the tree stay until the tile they belong to fills up, which is why there are more tile files than bundles. The private state stays small, because garbage collection deletes batches once they are in the tree. Object stores such as S3 and R2 hold the same files, so the sizes are the same there.

## What isn't measured here

These figures don't include AWS or Cloudflare. Their emulators run on your own computer and can't show the real cost of a network round trip, which is what dominates there. Each batch costs one DynamoDB transaction or D1 write, plus the file writes. Measure in your own account before you plan capacity.

## Running the benchmark

From a clone of the repository, after `pnpm install`:

```sh
pnpm bench
```

It takes a few minutes. To run one part, pass its name, for example `pnpm --filter @tessellog/bench bench proofs`. The parts are `append`, `latency`, `http`, `proofs` and `storage`. The code is in [`bench/run.ts`](../../bench/run.ts).
