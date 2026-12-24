---
"@tessellog/client": minor
---

The trust store keeps the checkpoint exactly as the log signed it, so if the log later rewrites its history you hold signed evidence. **Breaking for custom stores:** `CheckpointStore` now loads and saves the signed checkpoint as text (`load(): Promise<string | undefined>`, `save(signedCheckpoint: string)`), and `createMemoryCheckpointStore` takes text. A state file written by an older version, which holds only the checkpoint's text, is still read and is replaced with the signed checkpoint on the next save.
