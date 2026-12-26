# Performance

This page shows how fast tessellog is and how much space a log takes, measured on one machine. Your results depend on your machine, your storage and how busy they are.

The figures come from `pnpm bench`, which you can run yourself from a clone of the repository. They were taken with Node 24 on an 8-core Apple M2 laptop with 24 GB of memory, while other programs were running. Repeated runs varied by 10–30%, so the numbers below are rounded. Every entry is 100 bytes.

## Adding entries

| Storage | Entries per second |
|---|---:|
| Memory driver | 40,000 |
| A folder on disk (POSIX driver) | 14,000 |
| A folder on disk, with antispam | 13,500 |

These are for a program that calls `appender.add` directly and keeps thousands of entries in flight, as a busy service would. The benchmark waits for each round of 4,096 entries to be published, with a 100 ms checkpoint interval. That wait is most of the memory driver's time: 25 rounds of up to 100 ms each.

The appender stores entries in batches, and a whole batch costs one write to disk. A batch is written once it holds 256 entries, but only one is written at a time, and the next batch collects every entry that arrives meanwhile. In this benchmark, batches averaged 2,000 entries. On disk, most of the time goes on writing files and waiting for them, and their folders, to be flushed to the disk. That is what lets an acknowledged entry survive a power cut. Each batch is written together with a record of the next free position, so that losing a batch file can never make the log hand out a position twice. Both files are flushed side by side, and the record is only made visible once the batch is safely on disk.

Two numbers matter for latency. `add` resolves once the entry's position is safely stored. On a quiet log on disk that took 16 ms, and under 30 ms for 99% of entries. The entry can be proven once the next checkpoint is published, so that delay depends on `checkpointInterval`. With a 100 ms interval it was 101 ms. With the default of 10 seconds, it is up to 10 seconds. [Operating a log](./operations.md#tuning) explains the trade-offs.

## Adding entries over HTTP

`POST /add` in `@tessellog/http`, which `tessellog serve` uses, only replies once the entry is published. So each client that waits for its reply gets one entry per checkpoint interval. With `tessellog serve`'s one-second interval, 100 clients sending at once added 100 entries a second, and 400 clients 369. Each add took one second.

The server wasn't the limit in either case. To add entries faster over HTTP, send more requests at once or shorten the checkpoint interval. If your clients don't need to wait for publication, write your own handler that calls `appender.add` and replies straight away ([Writing a personality](./personalities.md)).

Witnesses add one round trip per checkpoint, to every witness the quorum needs, before the checkpoint is published ([Witnessing](./witnessing.md)).

## Checking entries

These were measured on a log of one million entries, held in memory so the figures show the cost of the checks rather than the network.

| Check | Time |
|---|---:|
| Prove one entry is in the log (`proveInclusion`) | 0.65 ms |
| Check the log only grew from 500,000 to 1,000,000 entries (`checkConsistency`) | 0.6 ms |
| Check an offline proof, with no network (`verifyTlogProof`) | 1.0 ms |
| Stream every entry, proving each one (`entries`) | 260,000 entries per second |

Most of a proof's time goes on hashing. Tiles store only some levels of the tree, so the client rebuilds a few hundred hashes from each tile it reads. Checking an offline proof also checks the log's signature. Over a network, fetching a handful of tiles takes longer than any of these checks.

An offline proof for this log was 1,124 bytes and held 20 hashes. A proof grows by one hash each time the log doubles in size, so a log of a billion entries needs 30.

## Storage

A log of 100,000 entries of 100 bytes took 13.6 MB on disk, 136 bytes per entry:

| Part | Size | Files |
|---|---:|---:|
| Entry bundles | 10.2 MB | 391 |
| Tiles of hashes | 3.2 MB | 411 |
| Private state (`.state`) | 0.15 MB | 4 |

Each entry costs its own size plus 2 bytes in a bundle, and 32 bytes of hashes in the tiles. A full bundle holds 256 entries, so 100,000 entries need 391 bundle files. Partial tiles at the edge of the tree stay until the tile they belong to fills up, which is why there are more tile files than bundles. The private state stays small, because garbage collection deletes batches once they are in the tree. It always keeps the newest batch, which here took 0.15 MB, alongside small files recording the tree, the next free position and how far garbage collection has got. Object stores such as S3 and R2 hold the same files, so the sizes are the same there.

## What isn't measured here

These figures don't include AWS or Cloudflare. Their emulators run on your own computer and can't show the real cost of a network round trip, which is what dominates there. Each batch costs one DynamoDB transaction or D1 write, plus the file writes. Measure in your own account before you plan capacity.

## Running the benchmark

From a clone of the repository, after `pnpm install`:

```sh
pnpm bench
```

It takes a few minutes. To run one part, pass its name, for example `pnpm --filter @tessellog/bench bench proofs`. The parts are `append`, `latency`, `http`, `proofs` and `storage`. The code is in [`bench/run.ts`](../../bench/run.ts).
