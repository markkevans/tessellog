# 17. A tlog-mirror in the witness package

- Status: accepted (experimental)
- Date: 2026-12-26

## Context

C2SP `tlog-mirror` describes a **mirror**: a cosigner that keeps its own copy of a log, serves it through `tlog-tiles`, and cosigns a checkpoint only once it holds every entry the checkpoint commits to. Its cosignature is the additional statement that the log's contents are durably stored somewhere the log's operator doesn't control. Sunlight implements a mirror in Go.

A client updates a mirror in three steps. `add-checkpoint`, as for a witness, moves the mirror's **pending checkpoint** forward with a consistency proof, without a cosignature. `add-entries` then streams the entries up to that checkpoint in **entry packages** aligned to 256, each with a subtree consistency proof. Once the mirror holds every entry, it commits the checkpoint as its **mirror checkpoint**, cosigns it and answers with the cosignature.

## Decision

**Where it lives.** `createMirror` and `MirrorStore` are in `@tessellog/witness`, beside `createWitness`. A mirror is a cosigner that reuses the witness's `add-checkpoint` checks (`checkpoint-submission.ts`), so a new package would add a publishing target and nothing else.

**What it signs.** Every entry package is checked against the checkpoint it names before anything is stored: the mirror hashes the package's entries (plus any earlier entries of the same bundle that it already holds), and checks the subtree consistency proof against the checkpoint's root. Before signing, it computes the root from its stored tiles and refuses with a 500 if that root differs from the checkpoint's, as the write path does (ADR 15). It commits the cosigned checkpoint with a compare-and-swap and never moves it back. A smaller upload that finishes after a larger one gets a 409.

**Storage.** `MirrorStore` holds, per origin, the pending checkpoint and the mirror checkpoint, each replaced with a compare-and-swap of the stored bytes, plus tiles and entry bundles in tlog-tiles' layout. Tiles and bundles are deterministic, because every package is proven against consistent checkpoints, so concurrent uploads may write the same tile. `createMemoryMirrorStore` and `openPosixMirrorStore` implement it, and `describeMirrorStore` in driver-conformance checks any implementation. The POSIX store keeps each log under the hex SHA-256 of its origin, in the layout the mirror serves. The pending checkpoint is kept as the log sent it. The served checkpoint keeps only the log's verified signatures, followed by the mirror's cosignature.

**The next entry is kept in memory**, starting at the mirror checkpoint's size. The spec allows acting on stale state, and a restarted mirror just asks clients to resend entries it may already hold.

**Tickets.** Every 409 and 202 carries a ticket for the checkpoint on its first line, so a client can finish an upload to a pending checkpoint that has since moved on. A ticket is the checkpoint as the log signed it, followed by an HMAC-SHA-256 tag over the origin and the checkpoint. The key is random and lives only in memory, so a ticket works only with the mirror instance that issued it and only for its own log, and a restart makes old tickets worthless (clients then resume from the current pending checkpoint). The mirror still opens a redeemed checkpoint with the log's keys, and accepts it only if its size is the upload end and it isn't behind the mirror checkpoint. Sunlight encrypts its tickets with XAES-256-GCM; the spec only asks that tickets be authenticated, and the checkpoint inside is public anyway.

**Compression and broken streams.** `add-entries` accepts `Content-Encoding: gzip` (through `DecompressionStream`) or none, answers 415 for anything else, and sends `Accept-Encoding: gzip` on every reply. A body that breaks off, or a gzip stream that stops decoding, counts as the end of the body: a 400 if no package arrived whole, a 202 otherwise.

**The cut tile.** Before signing a checkpoint whose size isn't a multiple of 256, the mirror writes the partial bundle and tiles at that size, taking the entries from the widest bundle it holds. A checkpoint redeemed from a ticket can be smaller than entries already uploaded, so the cut bundle may exist only inside a wider one.

**The client.** `createMirrorClient` remembers the size and next entry it last pushed, so a running log sends only new entries. A fresh client starts at entry zero and follows the mirror's 409, which says where to resume; a mirror takes back up to 2,048 entries it already holds. Each request carries at most 32 packages, as the spec recommends for hosting platforms with request size limits, and the mirror answers 202 until the upload is done. The client compresses with gzip only after a reply carries `Accept-Encoding: gzip`, which the spec allows without prior knowledge but which keeps the first request readable by any mirror. It counts a reply whose next entry doesn't move forward as no progress, and stops after three, so a mirror that answers 409 forever (or moves its next entry back) can't keep it looping.

**The log pushes.** The appender's `mirroring` option (since ADR 18, `startMirroring` in `@tessellog/witness/experimental`, fed by the appender's `onPublished`) pushes every published checkpoint to each mirror in the background. Each mirror has one push in flight at a time and only the newest publication waits behind it, so a slow mirror or a long first upload never queues work for every checkpoint published meanwhile. A failure goes to `onError` and the next publication tries again; republishing every ten minutes means a mirror that was down catches up without help. Mirror cosignatures aren't added to the published checkpoint: a mirror may take far longer than a witness, and publication must not wait for it. Mirroring needs the tlog-tiles layout, because a tlog-mirror stores tlog-tiles entries.

**Status codes** follow the spec and Sunlight: 415 for a body that isn't `application/octet-stream`, 400 for a malformed header or a truncated first package, 404 for an unknown log, 422 when the log has sent no checkpoint or a package fails its proof, 409 with `text/x.tlog.mirror-info` when the upload end or start doesn't match, 202 with the same body after a partial upload, and 200 with the cosignature lines. A client may resend at most 2,048 entries the mirror already holds, as in Sunlight.

**Not supported yet.** Sharing tickets between mirror instances, the optional `sign-subtree` endpoint, a minimum index other than zero (the spec forbids pruning without a retention policy), and running a mirror and a witness under one cosigner.

## Consequences

- The mirror is experimental while `tlog-mirror` is a draft.
- `interop/run.sh` pushes a log with `tessellog serve --mirror` to Sunlight's mirror (Go, @ 7622dc0) and to `tessellog mirror`, and checks each copy and cosignature with both tessellog's and Go's clients. No Go client pushes to a mirror yet, so Sunlight's side of the upload isn't tested against our mirror.
- Serving tiles needs nothing beyond `MirrorStore`. The mirror answers `GET <prefix>/<origin hash>/checkpoint` and `tile/…`, and a tlog-tiles client reads it as it would read the log.
