---
"@tessellog/driver-posix": patch
---

The POSIX driver removes its temporary files when a write fails, instead of leaving `<file>.tmp-<id>` behind after every storage error: when writing or syncing the temporary file fails, when renaming it into place fails, and, for a sequenced batch, the other half of the pair too. A failed integration now waits for its other tile and bundle writes to finish before it reports the failure and releases the lock, rather than leaving them running.
