---
"@tessellog/client": minor
"@tessellog/cli": patch
---

The trust store can no longer move backwards when checks run at the same time. Two checks sharing a store used to save in the order they finished, so a slower one could put an older checkpoint back, after which a fork of that older point was accepted. **Breaking for custom stores:** `CheckpointStore.save(signedCheckpoint, replaces)` must write only if the store still holds `replaces`, and return whether it did. When the store has changed, the client checks again against what it holds now and doesn't save an older checkpoint over a newer one; a monitor reports the change. `createFileCheckpointStore` takes a lock file, `<path>.lock`, so two processes can share one `--state` file, and treats a lock older than 30 seconds as left by a crash.
