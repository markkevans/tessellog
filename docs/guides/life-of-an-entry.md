# 6. The life of an entry

*Understanding transparency logs, part 6 of 7. Previous: [Tiles: logs as static files](./tiles.md). Next: [The trust model](./trust-model.md).*

From the moment your application calls `appender.add(entry)` to the moment anyone can prove the entry is in the log, it passes through three stages: **sequencing**, **integration** and **publication**.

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

`add` puts the entry in a **batch**. A batch is sealed when it reaches 256 entries or is 250 ms old (`batching.maxSize` and `batching.maxAge`). The storage driver then assigns the whole batch a range of contiguous indices and stores it durably.

When `add` resolves with `{ index }`, that index is the entry's for good. Even if the process crashes a moment later, the entry will be in the log at that index: the next writer finds the stored batch and carries on.

Sequencing is fast, because it is one small write per batch. But a sequenced entry is not yet provable, because it isn't in the tree.

## 2. Integration: the entry joins the tree

In the background, the appender takes sequenced batches in order and **integrates** them: it hashes the entries into the Merkle tree, writes the new and changed tiles and entry bundles, and moves the stored tree state forward to the new size and root. The tree state only ever moves forward, and only from the size it was at (a [compare-and-swap](./glossary.md)), so two writers can never integrate conflicting batches.

## 3. Publication: the entry becomes provable

Every checkpoint interval (10 seconds by default, `checkpointInterval`), if the tree has grown, the appender:
1. signs a checkpoint for the integrated tree;
2. if a [witness policy](./witnesses-and-split-views.md#policies-and-quorums) is set, sends it to every witness the quorum refers to, all at once, each with a consistency proof, and waits for their countersignatures (*cosignatures*) or a timeout;
3. writes the checkpoint file, once enough witnesses have countersigned (the *quorum*).

An unchanged checkpoint is re-signed every `checkpointRepublishInterval` (10 minutes), so readers can see the log is alive.

Only now can clients prove the entry, because only now is it in a checkpoint they can check against. `appender.awaitPublication(index)` resolves at this point. A personality that hands back a proof, or a [tlog proof](./verifying.md#offline-proofs-experimental) (experimental), waits for it. `@tessellog/http`'s `POST /add` waits for it too, so its response means the entry is published.

## Why three stages?

Giving an entry its position is quick: one small, safe write for a whole batch. Building the tree is slower: hashing, then writing tiles and bundles. Signing and getting witnesses to countersign is slower still, and only worth doing every few seconds.

Keeping the stages apart lets each run at its own pace. `add` can answer in milliseconds with a position that will never change. The tree is built from many entries at once, which costs far less than once per entry. And an application that needs a proof straight away can still wait for one with `awaitPublication`.

## When the log is busy: pushback

Sequencing can run ahead of integration. To keep that gap bounded, the appender counts entries added but not yet integrated. Past 4,096 (`pushback.maxOutstanding`), `add` throws a `PushbackError` instead of accepting more. Over HTTP that is a `503` with `retry-after: 1`. Clients slow down, and nothing is lost.

## Duplicates: antispam

Without antispam, adding the same entry twice gives it two indices. With antispam on, a repeat resolves with the original index and `isDup: true`, and isn't sequenced again. It is layered and best-effort: a bounded in-memory index of recent entries catches retries, and an optional persistent store remembers every integrated entry. See [Antispam and deduplication](./antispam.md).

## The limits on an entry

An entry is just bytes, which the log never looks inside, up to 65,535 bytes long in the standard tlog-tiles format (static CT logs allow up to 256 KiB). What an entry means, who may add one, and how it is validated are decided by your application, the **personality** built on the log ([Writing a personality](./personalities.md)).

## Shutting down and crashing

`appender.shutdown()` stops taking entries, sequences what's batched, integrates it, and publishes a final checkpoint. If the process dies instead, nothing durable is lost: sequenced batches are integrated by the next writer, and a cloud driver's writer lease simply expires. See [Operating a log](./operations.md).

Next: [the trust model: who trusts what, and what each check catches](./trust-model.md).
