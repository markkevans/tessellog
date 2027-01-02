# 19. Versioned stored formats

- Status: accepted
- Date: 2027-01-02

## Context

A log keeps two kinds of data. Its public files (checkpoints, tiles and entry bundles) follow C2SP tlog-tiles, so any client reads them whatever wrote them. Everything else is private state in formats tessellog made up: the POSIX driver's `.state/` folder, the batches and counters in S3 or R2 and in DynamoDB or D1, the antispam, witness and mirror stores, and the audit trail's evidence stores. Each has its own hand-written encoding, such as the POSIX witness store's size, root and origin, or the `TLB1` header on a POSIX batch.

After 1.0, an upgrade must keep reading all of it. Nothing records which format a store is in, so:
- a change to an encoding can't tell old data from corrupt data, and has nothing to key an upgrade on;
- an older release opened on state a newer one wrote misreads it, or rewrites it in the old form;
- no test shows that a release still reads what the previous one wrote. The tests write and read with the same code, so a changed encoding passes them.

## Decision

**Every store records its format.** Each kind of store has its own format number, starting at 1. The number is stored once per store, not on each record, as a marker written when the store is first opened:

| Store | Marker |
|---|---|
| POSIX log | `.state/format` |
| object-store log (S3, R2, or your own) | `.state/format` in the bucket, which also covers the coordinator's rows in DynamoDB or D1 |
| POSIX antispam, witness and mirror stores | `format` at the store's root |
| DynamoDB antispam store | an item with the key `format#antispam` |
| D1 antispam store | the `antispam` row of a `tessellog_format` table |
| file and object evidence stores | `.format` at the store's root or prefix, since a session may be called `format` and session names can't start with a dot |

The marker is one line of text: `tessellog <kind> format <n>`, such as `tessellog log format 1`.

**Opening a store checks the marker:**
- no marker and no data: write the current marker;
- no marker but data: the store predates markers, so it is format 1, and gets that marker;
- a lower number: upgrade the data, then write the new marker;
- the current number: carry on;
- a higher number, or a marker that doesn't parse: refuse, with an error that says a newer tessellog wrote the store and which format this release reads.

Only a writer writes a marker. A cloud driver checks it after taking the lease, and `createLogReader` reads state without writing one.

**What is promised.** Within a major version, every release reads every format an earlier release of that major wrote. A release that changes a format raises its number and upgrades older stores as it opens them. Once upgraded, a store can't be opened by a release older than the one that upgraded it, and `UPGRADING.md` says so. A major version may stop reading old formats, but only after `UPGRADING.md` has said how to upgrade through the last release that reads them.

**Compatibility fixtures.** For each format there is a fixture: a store written by the release that introduced the format, committed to the repository and never regenerated. Each fixture holds state part-way through normal work, such as batches sequenced but not yet integrated, partial tiles and antispam records, so that reading it tests more than an empty store. Tests open every fixture with the current code and carry on from it: they integrate what is pending, add entries and verify the whole log with a client. A second test writes the same state with the current code and compares it byte for byte with the fixture, wherever the bytes don't depend on time or randomness, so a changed encoding fails until it gets a new format number.

**Outside these markers:**
- the public files, which follow tlog-tiles;
- the client's trust store, which holds a checkpoint in the standard signed-note format;
- formats that name their own version: `tessellog/audit-trail/v1` commitments, `tessellog/audit-trail/evidence/v1` bundles and `tessellog/release/v1` manifests. A change to one of these gets a new name (`v2`), and readers go on accepting `v1` for the rest of the major version.

## Consequences

- Every store's open function checks and writes its marker. That's one small module per kind of storage: files, object stores, DynamoDB and D1.
- The stores written by 0.14.0 and earlier become format 1 without a migration, so the change is not breaking.
- An older release refuses a store that a newer one has upgraded, rather than damaging it.
- Each store gets a fixtures directory that grows by one fixture per format change. Fixtures are never edited; a failing fixture test means the change needs a new format number, or is a bug.
- The AWS and Cloudflare drivers check the log's marker through one function in `@tessellog/driver-object-store`. It starts in `/internal` (ADR 18), so a driver of your own built from the object-store parts has no marker until that function is made public.
