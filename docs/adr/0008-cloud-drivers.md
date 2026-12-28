# 8. Cloud drivers: an object store plus a coordinator

- Status: accepted
- Date: 2026-11-09
- Amended by: [ADR 15](./0015-the-write-path-refuses-what-it-cannot-verify.md)

## Context

Tessera's AWS driver uses S3 with Aurora MySQL. We wanted AWS and Cloudflare drivers that share as much as possible, and that can be tested locally.

## Decision

`@tessellog/driver-object-store` composes three contracts into a `LogDriver`:
- an **`ObjectStore`**: `get`, `put`, `delete` and `deleteMany`;
- a **`Coordinator`**: durable contiguous sequencing, reading sequenced entries back, tree state with compare-and-swap, and `forgetSequencedBefore`;
- a **`Lease`**: renewed on a timer for the life of the writer and before every integration, released on close (amended 2026-12-25, below).

Tiles and bundles are written before the tree state advances, so a lost compare-and-swap reveals a second writer.

**AWS (`@tessellog/driver-aws`)**
- Objects go in S3.
- The DynamoDB coordinator stores batch payloads in S3 under a random key, because DynamoDB items are capped at 400 KB.
- One `TransactWriteItems` call conditionally advances the counter and records the batch pointer. A crash can orphan a payload but never leave a gap.
- Lost races retry, and other errors stop.
- Items are validated with Zod.
- The lease is a conditional DynamoDB item. The antispam store keeps one item per identity, written with `attribute_not_exists`.

**Cloudflare (`@tessellog/driver-cloudflare`)**
- Objects go in R2.
- D1 runs each batch atomically against a single writer, so sequencing is one `INSERT … RETURNING` with no retry loop. Payloads live in R2.
- The lease and antispam store are D1 tables.
- The bindings are structural (`R2BucketLike`, `D1DatabaseLike`), so the package does not depend on `workers-types` at runtime.
- The recommended deployment runs the appender inside one Durable Object.

**Testing**
- AWS tests run against [Floci](https://github.com/floci-io/floci) 2.4.0, locally via `docker compose` and as a CI service container. MinIO's images are no longer published.
- Cloudflare tests use Miniflare's real R2 and D1.

## Consequences

- D1 binds and returns JS numbers as doubles. Indices therefore cross the D1 boundary as decimal text (`CAST(? AS INTEGER)` in, `CAST(… AS TEXT)` out) and stay exact up to SQLite's signed 64-bit limit, 2^63 − 1 entries. (Amended 2026-11-09; it was exact only to 2^53 before.)
- Object stores delete obsolete partials by enumerating the 255 possible widths in batches of 1,000 keys, which needs no `list` permission.
- The lease is fail-fast protection. Correctness rests on the transactions and the tree-state compare-and-swap.

## Amendment (2026-12-25): the lease covers the life of the writer

An external review found that the lease was renewed only by `writeIntegration`. A quiet log never integrates, so its lease ran out after 60 seconds while the process was still publishing, and a second writer could then open the log beside it. The compare-and-swaps stopped that from corrupting anything, but the two writers fought, and garbage collection kept running in a writer that had lost the lease.

`createLeasedDriver` now takes `leaseDuration` and renews the lease every third of it, from the moment it is created. A `Lease` throws `LeaseLostError` from `renew` when another owner holds the lease (the DynamoDB and D1 conditional updates). The driver then treats the lease as lost: `sequence`, `writeIntegration`, `writeCheckpoint` and `collectGarbage` reject with `lost the single-writer lease`, carrying the renewal's error as the cause, and renewal stops. Reads still work. Any other renewal failure, such as a throttled request, goes to `onError` and is retried at the next interval. Writes stop only if no renewal has succeeded for a whole `leaseDuration`, because by then another writer may have taken the lease. `close()` stops the timer and releases the lease. (Revised the same day after an external review: the first version treated every failed renewal as a lost lease.)

The lease is still fail-fast protection. Correctness still rests on the transactions and the tree-state compare-and-swap.


## Amendment (2026-12-28): `ObjectStore.list`

The audit trail's object evidence store found a session's events by reading sequence numbers from 0 until one was missing. A gap in the numbering, or a `forget` that stopped after its first delete, hid every later event: `read` returned a shortened session and `forget` left records and salts behind. `ObjectStore` now has `list(prefix)`, which returns every key under the prefix in order, across as many pages as the store needs, and the evidence store reads and forgets whatever it lists. The log driver still never lists, so a log's credentials need no list permission.
