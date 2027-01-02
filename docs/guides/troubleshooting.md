# When things go wrong

What to do when a log stops, a lock won't go away, a mirror refuses pushes or a key leaks. Each heading is a symptom or the message you will see. [Operating a log](./operations.md) covers running a log day to day, and [What to watch](./operations.md#what-to-watch) how to notice problems early.

## "log is held by another writer", or a POSIX lock that won't go away

Only one program may write to a log at a time ([drivers](./drivers.md#one-writer-at-a-time)). On AWS and Cloudflare, a crashed writer holds its lease until it runs out, after 60 seconds by default. Wait and try again. On POSIX, the lock is the file `.state/lock`, and the error names the process holding it. A lock left by a crashed process on the same computer is taken over automatically. If several programs start at once, only one of them takes it over. A program that crashes while taking over leaves `.state/lock.takeover-N` behind, and the error says to remove it. If the error names another computer, or the lock can't be read, delete `.state/lock` only once you are certain no other program is writing to the log.

## Entries aren't being published

If you use witnesses and they can't be reached, the log waits instead of publishing a checkpoint nobody has countersigned ([Witnessing](./witnessing.md)). `POST /add` answers `202`, and the entries keep their indices. Check that your witnesses are up and reachable. `failOpen: true` publishes without them, but then nothing protects your users from being shown a different history. Use it only if staying available matters more to you than that protection.

## The log has stopped and `onError` explains why

The appender refuses to sign anything it can't verify, and stops rather than carry on. It keeps refusing until the cause is fixed. Each message says what it found:
- *"corrupt sequenced batch …"*: a batch of entries waiting to be added to the tree no longer matches what was written, perhaps after a disk failure. The log won't add damaged entries at indices it has promised. Restore the batch from a backup, or treat its entries as lost, as for missing entries below.
- *"sequenced entries are missing from index N"*: a stored batch has gone, perhaps after a disk failure. The entries after it can't be given their promised indices, so nothing past N is added. Restore the missing batch from a backup if you have one. Otherwise rebuild the log from its public files with a [migration](./operations.md#migrating-a-log), and tell the callers who were given indices from N onwards that those entries were lost.
- *"sequenced batches overlap: index N is stored more than once"*: two stored batches both claim index N, perhaps after restoring `.state/` (or the coordinator's table) from a backup over newer batches, or because of a driver bug. Nothing has been lost, but the integrator can't tell which entry belongs at N, so nothing past it is added. Find the batches that repeat N and keep the one whose entries callers were given those indices for.
- *"the stored entry bundle … doesn't match its tile"* or *"… holds N entries, not M"*: an entry bundle in storage has been changed, or has lost or gained entries, since it was written. The log won't extend it, because the new bundle would drop or shift entries it has already published. Rebuild into fresh storage from a good copy of the bundles, such as a backup or a [mirror](./witnessing.md#mirrors-experimental), with a [migration](./operations.md#migrating-a-log).
- *"the stored tiles don't reproduce the tree's recorded root"*: a tile in storage has been changed since it was written. Don't edit it back by hand. Rebuild into fresh storage from the entry bundles with a [migration](./operations.md#migrating-a-log).
- *"the tree … is behind the published checkpoint"*: the private state is older than what the log has already published, usually because it was restored from an old backup. See [Backing up and restoring](./operations.md#backing-up-and-restoring).
- *"the tree at size N is not consistent with the last published checkpoint"*: the tree no longer extends what was published. Treat this as an incident. Find out what changed the storage before you rebuild.
- *"the stored checkpoint is for …"* or *"can't be read"*: the checkpoint in storage belongs to another log or is damaged. Check you pointed the appender at the right storage.
- *"no checkpoint is stored, but the tree already holds N entries"*: the storage has entries but no checkpoint. After a [migration](./operations.md#migrating-a-log) that's expected: start the appender once with `firstPublication: true`. Otherwise the checkpoint has been deleted. Restore it from a backup or a mirror. Signing a new one would let whoever deleted it choose the history the log continues from.
- *"the stored checkpoint isn't signed by this log's key"*: the checkpoint in storage wasn't signed by the appender's key. Either the appender has the wrong key, or someone without the key has replaced the checkpoint. Treat the second as an incident: the appender uses the stored checkpoint to check that it never signs a different history, so it won't sign until the right checkpoint is back.
- *"tree state changed while integrating"* or *"the checkpoint changed while publishing"*: another program is writing to the same log. Stop one of them.
- *"refusing to replace …, which already holds different content"* (POSIX): a tile or bundle on disk differs from the one the log is writing. Something else has written to the log's folder.

## Garbage collection reports *"corrupt .state/gc"* or *".state/gc says N entries were collected, more than …"*

The file recording how far partial tiles have been deleted is damaged, or is ahead of the log. Integrated sequencing state is still cleared, so nothing builds up, but no partial tiles are deleted until it's fixed. Restore `.state/gc` from a backup, or delete it: the next collection then goes through every filled tile from the start, which takes longer once but deletes nothing that is still needed.

## *"… is in tessellog log format 2, written by a newer tessellog"*, or *"… has a format marker that isn't a tessellog log store's"*

Every store records the format it is stored in ([ADR 19](../adr/0019-versioned-stored-formats.md)): in `.state/format` for a POSIX log or a log in an S3 or R2 bucket, in `format` for the POSIX antispam, witness and mirror stores, in the item `format#antispam` for a DynamoDB antispam store, in the `tessellog_format` table for a D1 one, and in `.format` for the file and object evidence stores. The first message means a newer release has opened the store and upgraded it, and this release can't read the result. Upgrade to that release again, or restore a backup taken before the upgrade. Never edit the marker to make an older release open the store, because it would misread the newer format.

The second message means the marker is damaged, or the folder belongs to a different kind of store, such as a witness store given to a log. Check the path. A marker holds one line, such as `tessellog log format 1`. If you are certain which kind of store the folder holds and that no newer release has used it, you can write that line back.

## A mirror refuses pushes

Mirroring failures go to `onError`, and the log carries on publishing. Each message names the mirror:
- *"refused the checkpoint with status 404: unknown log …"*: the mirror doesn't list your log. Ask its operator to add it, with your log's key.
- *"has a newer pending checkpoint (N) than this one"*: the mirror holds a checkpoint of your log that is larger than the one you published. Either another program is writing to your log, or its state was restored from an old backup. Treat it as an incident ([Backing up and restoring](./operations.md#backing-up-and-restoring)).
- *"returned no valid cosignature"*: the key you configured for the mirror doesn't match the one it signs with.
- *"kept answering 409 without taking entries"*: the mirror isn't accepting entries. Check with its operator.

## Your monitor reports a missing or mismatched file

A public file has been lost or damaged. Don't edit files by hand. The entry bundles are the source of truth. Rebuild the log into fresh storage with a [migration](./operations.md#migrating-a-log), then check the result with the monitor.

## Your private state is lost or out of date

Rebuild from the public files. See [Backing up and restoring](./operations.md#backing-up-and-restoring).

## The log's private key has been stolen or leaked

Anyone with the key can sign checkpoints in your log's name. Witnesses still refuse to countersign a checkpoint that rewrites the history they have seen, so clients that require witnesses stay protected. Even so, act quickly:
1. Generate a new key with the same name ([Keys and signing](./keys-and-signing.md)), and start signing with it.
2. Tell everyone who checks your log to trust the new verifier key and stop trusting the old one.
3. Ask your witnesses to accept the new key for your log.
4. Check the log with your monitor for anything signed with the old key that you didn't publish.
