# Operating a log

This page is for running a log for real: tuning it, shutting it down safely, backing it up, retiring or moving it, and knowing when something has gone wrong. It uses the names of the stages a record passes through (*sequencing*, *integration* and *publication*), which [The life of an entry](./life-of-an-entry.md) explains.

## Tuning

| Option | Default | Trade-off |
|---|---|---|
| `batching.maxSize` | 256 | Larger batches mean fewer storage writes, so more throughput. |
| `batching.maxAge` (ms) | 250 | The longest an entry waits for its batch to fill. Lower it for lower latency on quiet logs. |
| `checkpointInterval` (ms) | 10,000 | How often a new checkpoint is published. This bounds `awaitPublication`, and is the latency clients see before an entry is provable. Each publication costs a signature, a write and, with witnessing, a round to every witness the quorum refers to. |
| `checkpointRepublishInterval` (ms) | 600,000 | An unchanged checkpoint is re-signed this often, so readers can tell the log is alive. It must be at least `checkpointInterval`. |
| `pushback.maxOutstanding` | 4,096 | Entries accepted but not yet integrated before `add` throws `PushbackError`. |
| `garbageCollection.interval` (ms) | 60,000 | How often obsolete partial tiles and integrated sequencing state are deleted. `0` disables it. |
| `onError` | logs to the console | Receives failures from background work: integration, publication, garbage collection, antispam following. |

The appender validates all options with Zod when it is created. A mistake, such as an additional signer with the wrong name, throws at once with every problem listed.

<!-- snippet: operations/shutdown.ts -->
```ts
import { createAppender, createLogReader } from "@tessellog/appender";
import type { NoteSigner } from "@tessellog/core";
import { openPosixDriver } from "@tessellog/driver-posix";

export const runUntilSignalled = async (signer: NoteSigner) => {
  const driver = await openPosixDriver({ root: "./my-log" });
  const appender = createAppender({
    driver,
    signer,
    batching: { maxSize: 256, maxAge: 250 },
    checkpointInterval: 1_000,
    garbageCollection: { interval: 60_000 },
    onError: (error) => console.error("background task failed", error),
  });

  process.once("SIGTERM", async () => {
    await appender.shutdown();
    await driver.close();
  });
  return appender;
};

export const freeze = async () => {
  const driver = await openPosixDriver({ root: "./my-log" });
  const reader = createLogReader({ driver });
  console.log(`frozen at ${await reader.integratedSize()} entries`);
  return reader;
};
```

## Shutting down

`await appender.shutdown()` does the following, in order:
1. Stops accepting entries.
2. Sequences whatever is still batched.
3. Integrates everything sequenced.
4. Brings antispam up to date.
5. Publishes a final checkpoint.
6. Stops background work.

Then call the driver's `close()` to release its lock or lease. Pending `awaitPublication` calls resolve if the final checkpoint covers them, and reject otherwise.

If a process dies without shutting down, nothing durable is lost. Sequenced entries are integrated by the next writer, and a cloud lease simply expires.

## Garbage collection

When a tile fills up, its partial versions (`.p/1` … `.p/255`) become obsolete. The appender deletes them, and the matching partial bundles, up to the **published** checkpoint size. It also forgets sequenced batches that are integrated. Clients holding older checkpoints keep working: the client falls back to the full tile when a partial has gone. See [ADR 9](../adr/0009-garbage-collection-and-migration.md).

## Freezing a log

To stop a log for good, for example when a Certificate Transparency log that covers a fixed period reaches its end date:
1. Stop adding records, then shut down its appender with `appender.shutdown()`. That adds everything already accepted to the tree and publishes a final checkpoint.
2. From then on, read it with `createLogReader({ driver })`, as `freeze` does above. A reader never writes, so the log stays exactly as published.

Clients only need the public files, so a frozen log can be served as plain files from its storage, a web server or a CDN, with no tessellog code running. Its checkpoint is no longer re-signed, so it stops changing: tell your users the log is frozen, so a monitor doesn't mistake it for a stuck one. Keep a backup of the private state ([below](#backing-up-and-restoring)), because `createLogReader` and any later migration read the tree's size from it.

**Splitting a log by time (sharding).** Some logs, Certificate Transparency logs in particular, start a new log for each period, such as a year, and freeze the old one. Each shard is a complete, separate log with its own name, storage and appender. Nothing in tessellog links them: clients are told which logs exist.

## Migrating a log

`createMigrationTarget` copies a tlog-tiles log into a new driver. It works from the source's entry bundles alone:

<!-- snippet: operations/migrate.ts -->
```ts
import { createMigrationTarget } from "@tessellog/appender";
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import { parseVerifierKey } from "@tessellog/core";
import { openPosixDriver } from "@tessellog/driver-posix";

const verifier = parseVerifierKey("example.com/my-log+afda4ace+AcOem5yfbPSq9fNpNGwfDJ+fU8XvGDaJweXRm65tp4RB");
if (!verifier.ok) throw new Error(verifier.error);

const source = createHttpFetcher({ baseUrl: "https://old-log.example.com/" });
const latest = await createLogClient({
  fetcher: source,
  origin: "example.com/my-log",
  logVerifier: verifier.value,
}).latestCheckpoint();
if (!latest.ok) throw new Error(latest.error);

const driver = await openPosixDriver({ root: "./migrated-log" });
const migrated = await createMigrationTarget({ driver }).migrate({
  readEntryBundle: (address) => source.readEntryBundle(address),
  sourceSize: latest.value.checkpoint.size,
  sourceRoot: latest.value.checkpoint.rootHash,
});
console.log(migrated.ok ? "copied and verified; start an appender on ./migrated-log" : migrated.error);
await driver.close();
```

The migration target:
- copies bundles into the same indices, integrating as it goes;
- can fill an antispam store (`antispam`);
- resumes where it stopped if interrupted;
- succeeds only if the final root equals the source's root.

It **publishes no checkpoint**, so there is never a moment when two copies of the log both claim to be the real one. Once it succeeds, stop the old writer and start an appender on the new driver with the same key.

## Backing up and restoring

**What to back up.** A log has public files and private state ([drivers](./drivers.md)). Back up both:
- the public files: the checkpoint, the tiles and the entry bundles;
- the private state: the POSIX `.state/` folder, or for AWS and Cloudflare the bucket's `.state/` folder plus the DynamoDB table or D1 database.

**Taking a consistent copy.** The simplest way is to shut the appender down, copy everything, and start it again. A copy taken while the log is writing may catch the private state halfway through an update. Your cloud's own recovery features, such as DynamoDB point-in-time recovery or D1 Time Travel, are useful too, but only within the rule below.

**The one rule for restoring: never go back in time.** Never restore a log to a state older than its last published checkpoint. Here is why. Suppose the log published entries up to index 100, and you restore a backup from when it had 80. The log would hand out indices 80 to 100 again, to different entries. To everyone who saw the original entries, the log has now rewritten its history:
- witnesses refuse to cosign it;
- monitors raise an alarm;
- clients holding the newer checkpoint can't prove the log only grew.

The published history can't be taken back, so the restored log can't be trusted.

**If your private state is lost or too old,** rebuild from the public files instead. Entry bundles never change once written, so every published entry is still there. Open a new driver and run a [migration](#migrating-a-log) from the existing public files into it. That recovers every published entry at its original index, without rewinding anything. Entries that were sequenced but never published are lost. Their submitters never received a published proof, so they can add them again.

**The same rule applies to witnesses.** A witness that is restored to an older state has forgotten checkpoints it already cosigned. It could then be tricked into cosigning a different history ([part 4](./witnesses-and-split-views.md)). Back up a witness's store, but if you lose it, start a new witness with a new key rather than restoring an old copy.

## Running in production

- **One writer.** Run one appender per log. Drivers refuse a second writer (see [drivers](./drivers.md#one-writer-at-a-time)).
- **Back up the private state.** The public files can be rebuilt from the entry bundles, but the private state can't. For POSIX it is the `.state/` folder. For AWS and Cloudflare it is the bucket's `.state/` folder, which holds entries not yet added to the tree, plus the DynamoDB table or D1 database. See [Backing up and restoring](#backing-up-and-restoring).
- **Monitor your own log.** Run the [`monitor`](../../examples/monitor) against your public URL. It is the cheapest way to learn that your log serves something unverifiable.
- **Watch `onError`.** Repeated failures mean the log is not advancing, even though `add` may still succeed until pushback starts.
- **Serve reads from storage or a CDN**, not from the writer. See [personalities](./personalities.md#serving-reads-at-scale).

## What to watch

A log can look fine to the people adding records while it is quietly stuck. Watch these:
- **Checkpoint age.** If the checkpoint stops changing while records are being added, the log isn't publishing. Your [monitor](../../examples/monitor) sees this directly: alert when the size hasn't grown for several checkpoint intervals.
- **`onError`.** Background work (adding entries to the tree, publishing, clean-up) reports its failures here. An occasional failure may be a passing network problem. Repeated failures mean the log isn't moving forward.
- **`202` and `503` responses** from `POST /add`. A `202` means an entry wasn't published in time, often because witnesses aren't answering. A `503` means the log is too busy and is pushing back.
- **Your monitor's alarms.** An alarm means the log served something that doesn't check out. Treat it as an incident.

## When things go wrong

**"log is held by another writer", or a POSIX lock that won't go away.** Only one program may write to a log at a time ([drivers](./drivers.md#one-writer-at-a-time)). On AWS and Cloudflare, a writer that crashed holds its lease until it runs out (60 seconds by default), so wait and try again. On POSIX, the lock is the file `.state/lock`. Delete it only once you are certain no other program is writing to the log.

**Entries aren't being published.** If you use witnesses and they can't be reached, the log waits rather than publishing a checkpoint nobody has countersigned ([Witnessing](./witnessing.md)). `POST /add` answers `202`, and the entries keep their indices. Check that your witnesses are up and reachable. `failOpen: true` publishes without them, but then nothing protects your users from being shown a different history. Only use it if being available matters more to you than that protection.

**Your monitor reports a missing or mismatched file.** Some public file has been lost or damaged. Don't edit files by hand. The entry bundles are the source of truth: rebuild the log into fresh storage with a [migration](#migrating-a-log), and check the result with the monitor.

**Your private state is lost or out of date.** Rebuild from the public files. See [Backing up and restoring](#backing-up-and-restoring).

**The log's private key has been stolen or leaked.** Anyone with the key can sign checkpoints in your log's name. Witnesses still refuse to countersign a checkpoint that rewrites the history they have seen, so clients that require witnesses stay protected, but act quickly:
1. Generate a new key with the same name ([Keys and signing](./keys-and-signing.md)), and start signing with it.
2. Tell everyone who checks your log to trust the new verifier key and stop trusting the old one.
3. Ask your witnesses to accept the new key for your log.
4. Check the log with your monitor for anything signed with the old key that you didn't publish.

## Upgrading

- **Upgrade all the packages together.** All eleven `@tessellog/*` packages share one version number, and are tested together at that version.
- **Read the changelogs first.** Each package's `CHANGELOG.md`, in its folder on [GitHub](https://github.com/markkevans/tessellog/tree/main/packages) and in the installed package, lists every change. While tessellog is below version 1.0, a minor release (such as 0.5 to 0.6) may change the API in ways that need code changes. The changelog says what to change.
- **Your published log is safe across upgrades.** The public files follow the C2SP tlog-tiles standard, so they don't change between versions. If a release ever changes how private state is stored, its changelog will say so and explain what to do.
- **Shut down cleanly before upgrading** (`appender.shutdown()`), then start the new version on the same storage.
- **Experimental features may change** in any minor release. Today that means offline proofs (tlog proofs). See [ADR 13](../adr/0013-offline-proofs-with-tlog-proof.md).
