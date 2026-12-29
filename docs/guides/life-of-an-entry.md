# 6. The life of an entry

*Understanding transparency logs, part 6 of 7. Previous: [Tiles: logs as static files](./tiles.md). Next: [The trust model](./trust-model.md).*

Your application calls `appender.add(entry)`. Some time later, anyone can prove the entry is in the log. In between, the entry passes through three stages: **sequencing**, **integration** and **publication**.

```mermaid
sequenceDiagram
  participant App as Your application
  participant Appender
  participant Storage as Storage driver
  participant Witness as Witnesses
  App->>Appender: add(entry)
  Note over Appender: batch with others<br/>(up to 256 entries or 250 ms)
  Appender->>Storage: sequence the batch: assign contiguous indices
  Storage-->>Appender: indices are durable
  Appender-->>App: { index, isDup: false }
  Note over Appender: integrate in the background
  Appender->>Storage: write new tiles and bundles,<br/>advance the tree state
  Note over Appender: every checkpoint interval (10 s)
  Appender->>Witness: new checkpoint, with a consistency proof
  Witness-->>Appender: cosignatures
  Appender->>Storage: publish the checkpoint
  Note over App: awaitPublication(index) resolves:<br/>the entry is provable
```

## 1. Sequencing: the entry gets its index

`add` puts the entry in a **batch** with others. The appender starts storing a batch once 256 entries are waiting or the oldest has waited 250 ms (`batching.writeAtSize` and `batching.writeAtAge`). The storage driver then gives the whole batch a range of contiguous indices and stores it durably. Only one batch is stored at a time. Entries that arrive meanwhile all go into the next batch, however many there are, so a busy log writes fewer, larger batches.

When `add` resolves with `{ index }`, that index belongs to the entry for good. The process might crash a moment later. The entry will still be in the log at that index, because the next writer finds the stored batch and carries on.

Sequencing is fast, just one small write per batch, but a sequenced entry isn't provable yet, because it isn't in the tree.

## 2. Integration: the entry joins the tree

In the background, the appender takes sequenced batches in order and **integrates** them. It hashes the entries into the Merkle tree and writes the new and changed tiles and entry bundles. Then it moves the stored tree state forward to the new size and root. The tree state only ever moves forward, and only from the size it was at. This is a [compare-and-swap](./glossary.md). It means two writers can never integrate conflicting batches.

## 3. Publication: the entry becomes provable

Every checkpoint interval, if the tree has grown, the appender:
1. signs a checkpoint for the integrated tree;
2. if a [witness policy](./witnesses-and-split-views.md#policies-and-quorums) is set, sends it to every witness the quorum refers to, all at once, each with a consistency proof, and waits for their cosignatures or a timeout;
3. writes the checkpoint file once enough witnesses have cosigned to meet the quorum.

The interval is 10 seconds by default (`checkpointInterval`). If nothing has changed, the appender still re-signs the checkpoint every `checkpointRepublishInterval` (10 minutes). That lets readers see the log is alive.

Only now can clients prove the entry, because only now is it in a checkpoint they can check against. `appender.awaitPublication(index)` resolves at this point. A personality that hands back a proof, or a [tlog proof](./verifying.md#offline-proofs-experimental) (experimental), waits for it. So does `POST /add` in `@tessellog/http`, so its response means the entry is published.

## Why three stages?

Each stage costs a different amount. Giving an entry its position is quick: one small, safe write for a whole batch. Building the tree is slower, because it means hashing and then writing tiles and bundles. Signing and getting witnesses to cosign is slower still, and only worth doing every few seconds.

Keeping the stages apart lets each run at its own pace. `add` can answer in milliseconds with a position that will never change. The tree is built from many entries at once, which costs far less than building it once per entry. And if your application needs a proof straight away, it can still wait for one with `awaitPublication`.

## When the log is busy: pushback

Sequencing can run ahead of integration. To keep that gap bounded, the appender counts entries that were added but not yet integrated. Past 4,096 (`pushback.maxOutstanding`), `add` throws a `PushbackError` instead of accepting more. This is called **pushback**. Over HTTP it's a `503` with `retry-after: 1`. Clients slow down, and nothing is lost.

## Duplicates: antispam

Without antispam, adding the same entry twice gives it two indices. With antispam on, a repeat resolves with the original index and `isDup: true`, and isn't sequenced again. Antispam is layered and best-effort. A bounded in-memory index of recent entries catches retries. An optional persistent store remembers every integrated entry. See [Antispam and deduplication](./antispam.md).

## The limits on an entry

To the log, an entry is just bytes. It never looks inside. In the standard tlog-tiles format an entry can be up to 65,535 bytes long, and static CT logs allow up to 256 KiB. Your application decides what an entry means, who may add one and how it's validated. That application is called the **personality** ([Writing a personality](./personalities.md)).

## Shutting down and crashing

`appender.shutdown()` stops taking entries. It sequences what's batched, integrates it and publishes a final checkpoint. If the process dies instead, nothing durable is lost. A cloud driver's writer lease runs out, and the next writer integrates the sequenced batches. See [Operating a log](./operations.md).

Next: [the trust model: who trusts what, and what each check catches](./trust-model.md).
