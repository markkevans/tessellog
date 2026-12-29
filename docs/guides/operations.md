# Operating a log

This page is for running a log for real. It covers tuning, safe shutdown, backups, retiring or moving a log, and spotting when something has gone wrong. It refers to the stages a record passes through: *sequencing*, *integration* and *publication*. [The life of an entry](./life-of-an-entry.md) explains them.

## Tuning

For measured figures, such as entries per second and bytes per entry, see [Performance](./performance.md).

| Option | Default | Trade-off |
|---|---|---|
| `batching.writeAtSize` | 256 | Once this many entries are waiting, the appender starts storing them as a batch. It isn't a maximum. Larger batches mean fewer storage writes, so more throughput. While one batch is being stored, the next one collects every entry that arrives, even beyond this size, up to `pushback.maxOutstanding`, which is the real limit. So the largest batch is `pushback.maxOutstanding` entries of the largest size: 4,096 entries of 65,535 bytes (268 MB) with the defaults, or 1 GiB for a static-CT log, whose entries can reach 256 KiB. The appender holds a batch in memory and the driver writes it as one file or object. |
| `batching.writeAtAge` (ms) | 250 | Once the oldest waiting entry is this old, the appender starts storing the batch, even if it is smaller than `writeAtSize`. An entry can wait longer while an earlier batch is still being stored. Lower it for lower latency on quiet logs. |
| `checkpointInterval` (ms) | 10,000 | How often a new checkpoint is published. This bounds `awaitPublication`, and is the latency clients see before an entry is provable. Each publication costs a signature, a write and, with witnessing, a round to every witness the quorum refers to. |
| `checkpointRepublishInterval` (ms) | 600,000 | An unchanged checkpoint is re-signed this often. With witnessing, it gets fresh cosignatures, and their times show the log is still running. An Ed25519 signature on the same checkpoint is the same each time, so without witnesses a reader can't tell a re-signed checkpoint from the old one. It must be at least `checkpointInterval`. |
| `pushback.maxOutstanding` | 4,096 | Entries accepted but not yet integrated before `add` throws `PushbackError`. |
| `garbageCollection.interval` (ms) | 60,000 | How often obsolete partial tiles and integrated sequencing state are deleted. `0` disables it. |
| `firstPublication` | `false` | Set it once, on the first start after a migration, so the appender signs a checkpoint for entries that have none. A new, empty log doesn't need it: it publishes its empty checkpoint before adding anything. |
| `logVerifier` | the signer's own | The key the appender checks the stored checkpoint with. Signers made from a key (`signerFromKey`, `createRFC6962Signer`, the KMS signers) carry it. A custom `NoteSigner` without a `verifier` needs it. |
| `onError` | logs to the console | Receives failures from background work: integration, publication, garbage collection, antispam following. |

The appender checks all its options with Zod when you create it. If something is wrong, such as an additional signer with the wrong name, it throws straight away and lists every problem.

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
    batching: { writeAtSize: 256, writeAtAge: 250 },
    checkpointInterval: 1_000,
    garbageCollection: { interval: 60_000 },
    onError: (error) => console.error("background task failed", error),
  });

  const stop = async () => {
    await appender.shutdown();
    await driver.close();
  };
  process.once("SIGTERM", () => {
    stop().catch((error: unknown) => console.error("shutdown failed", error));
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

Then call the driver's `close()` to release its lock or lease. Any pending `awaitPublication` call resolves if the final checkpoint covers its entry, and rejects if it doesn't.

If a process dies without shutting down, nothing durable is lost. The next writer integrates any sequenced entries, and a cloud lease expires on its own.

## Garbage collection

When a tile fills up, its partial versions (`.p/1` … `.p/255`) are no longer needed. The appender deletes them and the matching partial bundles, but only up to the **published** checkpoint size. It also forgets sequenced batches once they are integrated. Clients holding older checkpoints keep working. When a partial tile has gone, the client reads the full tile instead. See [ADR 9](../adr/0009-garbage-collection-and-migration.md).

## Freezing a log

You may want to stop a log for good. A Certificate Transparency log that covers a fixed period, for example, stops at its end date. To freeze a log:
1. Stop adding records, then shut down its appender with `appender.shutdown()`. This adds everything already accepted to the tree and publishes a final checkpoint.
2. From then on, read it with `createLogReader({ driver })`, as `freeze` does above. A reader never writes, so the log stays exactly as published.

Clients only need the public files. You can serve a frozen log as plain files from its storage, a web server or a CDN, with no tessellog code running. Its checkpoint is no longer re-signed, so it stops changing. Tell your users the log is frozen, so their monitors don't mistake it for a stuck one. Keep a backup of the private state ([below](#backing-up-and-restoring)). `createLogReader` and any later migration read the tree's size from it.

Some logs, Certificate Transparency logs in particular, start a new log for each period, such as a year, and freeze the old one. This is known as **sharding**. Each shard is a complete, separate log with its own name, storage and appender. Nothing in tessellog links them. Clients are told separately which logs exist.

## Migrating a log

`createMigrationTarget` copies a tlog-tiles log into a new driver. It needs only the source's entry bundles.

<!-- snippet: operations/migrate.ts -->
```ts
import { createMigrationTarget } from "@tessellog/appender";
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import { verifierFromKey } from "@tessellog/core";
import { openPosixDriver } from "@tessellog/driver-posix";

const source = createHttpFetcher({ baseUrl: "https://old-log.example.com/" });
const latest = await createLogClient({
  fetcher: source,
  logVerifier: verifierFromKey("example.com/my-log+afda4ace+AcOem5yfbPSq9fNpNGwfDJ+fU8XvGDaJweXRm65tp4RB"),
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

It **publishes no checkpoint**. That way, two copies of the log never both claim to be the real one. Once it succeeds, stop the old writer and start an appender on the new driver with the same key and `firstPublication: true`. An appender refuses to sign when it finds entries but no stored checkpoint, because that is also what deleting the checkpoint looks like. `firstPublication: true` tells it this is the first checkpoint for these entries. Leave it out after that first start.

## Backing up and restoring

A log has public files and private state ([drivers](./drivers.md)). Back up both:
- the public files: the checkpoint, the tiles and the entry bundles;
- the private state: the POSIX `.state/` folder, or for AWS and Cloudflare the bucket's `.state/` folder plus the DynamoDB table or D1 database.

The simplest way to take a consistent copy is to shut the appender down, copy everything, and start it again. A copy taken while the log is writing may catch the private state halfway through an update. Your cloud's own recovery features, such as DynamoDB point-in-time recovery or D1 Time Travel, help too, but only within the rule below.

The one rule for restoring is never to go back in time: don't restore a log's private state to a point older than its last integration. The log writes tiles and entry bundles before it publishes a checkpoint that covers them, so the public files can be ahead of the last checkpoint. A backup taken at the last published checkpoint can therefore still be too old. The restored log would give indices that already have tiles to different entries, and its new tiles would disagree with the ones already written.

If the log published entries up to index 100 and you restore a backup from when it had 80, it would hand out indices 80 to 100 again, to different entries. Everyone who saw the original entries now sees a log that has rewritten its history:
- witnesses refuse to cosign it;
- monitors raise an alarm;
- clients holding the newer checkpoint can't prove the log only grew.

Published history can't be taken back, so the restored log can no longer be trusted.

If your private state is lost or too old, rebuild from the public files instead. Entry bundles never change once written, so every published entry is still there. Open a new driver and run a [migration](#migrating-a-log) from the existing public files into it. This recovers every published entry at its original index, without rewinding anything. Entries that were sequenced but never published are lost. Their submitters never received a published proof, so they can add them again.

The same rule applies to witnesses and mirrors. A witness restored to an older state has forgotten checkpoints it already cosigned. It could then be tricked into cosigning a different history ([part 4](./witnesses-and-split-views.md)). Back up a witness's store. If you lose it, start a new witness with a new key instead of restoring an old copy. A mirror restored to an older state has lost entries it vouched for ([Looking after a mirror](./witnessing.md#looking-after-a-mirror)).

## Locking the stored files

Clients notice when a log's files are changed: a rewritten tile or bundle makes proofs fail. But noticing isn't enough if the original files are gone. Your storage can keep them for you, so that whoever runs the writer, or steals its credentials, can add files but can't destroy the ones already there.

### On S3: Object Lock

Create the bucket with Object Lock turned on. This also turns on versioning. Set a default retention period in compliance mode. In compliance mode nobody can delete a version or shorten its retention before the period ends, not even the account's root user. In governance mode, anyone with `s3:BypassGovernanceRetention` can.

The log works on such a bucket unchanged:
- tiles and entry bundles are written once and never change;
- each new checkpoint, and the garbage collector's progress marker, become a new version, and earlier versions stay;
- garbage collection's deletes add delete markers, and the partial tiles they hide stay as earlier versions.

Give the writer only the permissions in [Choosing a storage driver](./drivers.md#aws-s3-and-dynamodb). Never give it `s3:DeleteObjectVersion`, `s3:PutObjectRetention`, `s3:BypassGovernanceRetention`, `s3:PutBucketObjectLockConfiguration`, `s3:PutBucketVersioning` or `s3:PutLifecycleConfiguration`.

Earlier versions cost storage. With the default intervals, the checkpoint gains up to 263,000 versions a month, each the size of one checkpoint. An administrator, not the writer, can add a lifecycle rule that expires noncurrent versions once they are older than the retention period. If a file is ever rewritten, copy its earlier version back. For the DynamoDB table, turn on point-in-time recovery.

### On R2: bucket locks

Add a bucket lock rule for the prefix `tile/`, with a retention period or indefinitely. That prefix holds every tile and entry bundle, including static-CT data tiles, unless you set your own `entriesPath`. Don't lock the `checkpoint` object, which is replaced each time the log publishes, or `.state/`, which holds entries waiting to be added to the tree and is cleared once they are.

Open the driver with `keepPartialTiles: true`. Garbage collection then leaves partial tiles alone, because the lock would refuse to delete them, but still clears `.state/` and the D1 database. Each integration that ends part-way through a tile leaves a partial tile behind. Garbage collection still moves past them, so if you remove the lock and turn the option off, it deletes later partial tiles but not the ones it skipped.

If the writer crashes part-way through writing tiles, the retry finds them locked. The driver reads each one back and carries on when its content matches, so a lock never stops a healthy log.

Anyone whose API token can edit the bucket's configuration can remove a lock rule, so keep that permission away from the writer. A Worker's R2 binding can read and write objects but can't change locks. For the D1 database, D1 Time Travel can restore an earlier state, within [the rule for restoring](#backing-up-and-restoring).

## Running in production

- Run one appender per log. Drivers refuse a second writer ([drivers](./drivers.md#one-writer-at-a-time)).
- Back up the private state. You can rebuild the public files from the entry bundles, but not the private state. For POSIX it is the `.state/` folder. For AWS and Cloudflare it is the bucket's `.state/` folder, which holds entries not yet added to the tree, plus the DynamoDB table or D1 database. See [Backing up and restoring](#backing-up-and-restoring).
- Monitor your own log. Run [`tessellog monitor`](./cli.md#checking-a-log) against your public URL. It's the cheapest way to find out that your log serves something that doesn't verify.
- Watch `onError`. Repeated failures mean the log isn't moving forward, even though `add` may keep succeeding until pushback starts.
- Serve reads from storage or a CDN instead of the writer. See [personalities](./personalities.md#serving-reads-at-scale).

## What to watch

A log can look fine to the people adding records while it is stuck. Watch these signs:
- **Checkpoint age.** If the checkpoint stops changing while records are being added, the log isn't publishing. Your [monitor](./cli.md#checking-a-log) sees this directly. Alert when the size hasn't grown for several checkpoint intervals.
- **`onError`.** Background work (adding entries to the tree, publishing, pushing to mirrors, clean-up) reports its failures here. An occasional failure may be a passing network problem. A failure that keeps happening is reported once, then again if its message changes, if it returns after the log has published, or every `errorRepeatInterval` (five minutes by default) while it lasts. It means the log isn't moving forward.
- **`202` and `503` responses** from `POST /add`. A `202` means an entry wasn't published in time, often because witnesses aren't answering. A `503` means the log is too busy and is pushing back.
- **Your monitor's alarms.** An alarm means the log served something that doesn't check out. Treat it as an incident.

`appender.status()` reports the first two from inside the writer, so a health check can see them without fetching anything. It returns:
- `integratedSize`: the tree's size, once the appender has started;
- `publishedSize`: the size of the last checkpoint this appender published;
- `unpublishedEntries`: how many entries are in the tree but not yet in a checkpoint;
- `lastPublishedAt`: when that checkpoint was written, in milliseconds since 1970;
- `lastFailure`: the message and time of the most recent background failure, including repeats not passed to `onError`;
- `healthy`: false while there has been a background failure since the last checkpoint was published.

A failure stays in `lastFailure` after the work recovers, and `healthy` turns true again once the log publishes. This check reports entries left unpublished for five checkpoint intervals, and failures since the last checkpoint:

<!-- snippet: operations/status.ts -->
```ts
import type { Appender } from "@tessellog/appender";

export const healthProblems = (appender: Appender, checkpointInterval: number): readonly string[] => {
  const { unpublishedEntries, lastPublishedAt, lastFailure, healthy } = appender.status();
  const stuck = unpublishedEntries > 0n && (lastPublishedAt ?? 0) < Date.now() - 5 * checkpointInterval;
  return [
    ...(stuck ? [`${unpublishedEntries} entries are waiting to be published`] : []),
    ...(healthy ? [] : [`background work is failing: ${lastFailure?.message ?? ""}`]),
  ];
};
```

## When things go wrong

**"log is held by another writer", or a POSIX lock that won't go away.** Only one program may write to a log at a time ([drivers](./drivers.md#one-writer-at-a-time)). On AWS and Cloudflare, a crashed writer holds its lease until it runs out, after 60 seconds by default. Wait and try again. On POSIX, the lock is the file `.state/lock`, and the error names the process holding it. A lock left by a crashed process on the same computer is taken over automatically. If several programs start at once, only one of them takes it over. A program that crashes while taking over leaves `.state/lock.takeover-N` behind, and the error says to remove it. If the error names another computer, or the lock can't be read, delete `.state/lock` only once you are certain no other program is writing to the log.

**Entries aren't being published.** If you use witnesses and they can't be reached, the log waits instead of publishing a checkpoint nobody has countersigned ([Witnessing](./witnessing.md)). `POST /add` answers `202`, and the entries keep their indices. Check that your witnesses are up and reachable. `failOpen: true` publishes without them, but then nothing protects your users from being shown a different history. Use it only if staying available matters more to you than that protection.

**The log has stopped and `onError` explains why.** The appender refuses to sign anything it can't verify, and stops rather than carry on. It keeps refusing until the cause is fixed. Each message says what it found:
- *"corrupt sequenced batch …"*: a batch of entries waiting to be added to the tree no longer matches what was written, perhaps after a disk failure. The log won't add damaged entries at indices it has promised. Restore the batch from a backup, or treat its entries as lost, as for missing entries below.
- *"sequenced entries are missing from index N"*: a stored batch has gone, perhaps after a disk failure. The entries after it can't be given their promised indices, so nothing past N is added. Restore the missing batch from a backup if you have one. Otherwise rebuild the log from its public files with a [migration](#migrating-a-log), and tell the callers who were given indices from N onwards that those entries were lost.
- *"sequenced batches overlap: index N is stored more than once"*: two stored batches both claim index N, perhaps after restoring `.state/` (or the coordinator's table) from a backup over newer batches, or because of a driver bug. Nothing has been lost, but the integrator can't tell which entry belongs at N, so nothing past it is added. Find the batches that repeat N and keep the one whose entries callers were given those indices for.
- *"the stored entry bundle … doesn't match its tile"* or *"… holds N entries, not M"*: an entry bundle in storage has been changed, or has lost or gained entries, since it was written. The log won't extend it, because the new bundle would drop or shift entries it has already published. Rebuild into fresh storage from a good copy of the bundles, such as a backup or a [mirror](./witnessing.md#mirrors-experimental), with a [migration](#migrating-a-log).
- *"the stored tiles don't reproduce the tree's recorded root"*: a tile in storage has been changed since it was written. Don't edit it back by hand. Rebuild into fresh storage from the entry bundles with a [migration](#migrating-a-log).
- *"the tree … is behind the published checkpoint"*: the private state is older than what the log has already published, usually because it was restored from an old backup. See [Backing up and restoring](#backing-up-and-restoring).
- *"the tree at size N is not consistent with the last published checkpoint"*: the tree no longer extends what was published. Treat this as an incident. Find out what changed the storage before you rebuild.
- *"the stored checkpoint is for …"* or *"can't be read"*: the checkpoint in storage belongs to another log or is damaged. Check you pointed the appender at the right storage.
- *"no checkpoint is stored, but the tree already holds N entries"*: the storage has entries but no checkpoint. After a [migration](#migrating-a-log) that's expected: start the appender once with `firstPublication: true`. Otherwise the checkpoint has been deleted. Restore it from a backup or a mirror. Signing a new one would let whoever deleted it choose the history the log continues from.
- *"the stored checkpoint isn't signed by this log's key"*: the checkpoint in storage wasn't signed by the appender's key. Either the appender has the wrong key, or someone without the key has replaced the checkpoint. Treat the second as an incident: the appender uses the stored checkpoint to check that it never signs a different history, so it won't sign until the right checkpoint is back.
- *"tree state changed while integrating"* or *"the checkpoint changed while publishing"*: another program is writing to the same log. Stop one of them.
- *"refusing to replace …, which already holds different content"* (POSIX): a tile or bundle on disk differs from the one the log is writing. Something else has written to the log's folder.

**Garbage collection reports *"corrupt .state/gc"* or *".state/gc says N entries were collected, more than …"*.** The file recording how far partial tiles have been deleted is damaged, or is ahead of the log. Integrated sequencing state is still cleared, so nothing builds up, but no partial tiles are deleted until it's fixed. Restore `.state/gc` from a backup, or delete it: the next collection then goes through every filled tile from the start, which takes longer once but deletes nothing that is still needed.

**A mirror refuses pushes.** Mirroring failures go to `onError`, and the log carries on publishing. Each message names the mirror:
- *"refused the checkpoint with status 404: unknown log …"*: the mirror doesn't list your log. Ask its operator to add it, with your log's key.
- *"has a newer pending checkpoint (N) than this one"*: the mirror holds a checkpoint of your log that is larger than the one you published. Either another program is writing to your log, or its state was restored from an old backup. Treat it as an incident ([Backing up and restoring](#backing-up-and-restoring)).
- *"returned no valid cosignature"*: the key you configured for the mirror doesn't match the one it signs with.
- *"kept answering 409 without taking entries"*: the mirror isn't accepting entries. Check with its operator.

**Your monitor reports a missing or mismatched file.** A public file has been lost or damaged. Don't edit files by hand. The entry bundles are the source of truth. Rebuild the log into fresh storage with a [migration](#migrating-a-log), then check the result with the monitor.

**Your private state is lost or out of date.** Rebuild from the public files. See [Backing up and restoring](#backing-up-and-restoring).

**The log's private key has been stolen or leaked.** Anyone with the key can sign checkpoints in your log's name. Witnesses still refuse to countersign a checkpoint that rewrites the history they have seen, so clients that require witnesses stay protected. Even so, act quickly:
1. Generate a new key with the same name ([Keys and signing](./keys-and-signing.md)), and start signing with it.
2. Tell everyone who checks your log to trust the new verifier key and stop trusting the old one.
3. Ask your witnesses to accept the new key for your log.
4. Check the log with your monitor for anything signed with the old key that you didn't publish.

## Upgrading

- Upgrade all the packages together. All fourteen `@tessellog/*` packages share one version number, and are tested and released together at that version.
- Read the changelog first. The [changelog](https://github.com/markkevans/tessellog/blob/main/CHANGELOG.md) and the [GitHub Releases](https://github.com/markkevans/tessellog/releases) list every change in each version once, with the packages it touched. Each package's own `CHANGELOG.md`, in its folder and in the installed package, lists the changes to that package. While tessellog is below version 1.0, a minor release (such as 0.5 to 0.6) may change the API in ways that need code changes. The changelog says what to change.
- Upgrades don't touch your published log. The public files follow the C2SP tlog-tiles standard, so they don't change between versions. If a release ever changes how private state is stored, its changelog will say so and explain what to do.
- Shut down cleanly with `appender.shutdown()` before upgrading, then start the new version on the same storage.
- Experimental features may change in any minor release. Today that means offline proofs, also called tlog proofs ([ADR 13](../adr/0013-offline-proofs-with-tlog-proof.md)), mirrors ([ADR 17](../adr/0017-tlog-mirror.md)) and subtree consistency proofs ([ADR 16](../adr/0016-subtree-cosignatures-and-sign-subtree.md)). [Status](./concepts.md#status) lists what each covers.
