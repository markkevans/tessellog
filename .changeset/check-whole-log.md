---
"@tessellog/client": minor
---

`LogClient.checkLog()` checks a whole log, like Tessera's `fsck`. After the checks `latestCheckpoint` makes, it reads every entry bundle in order, rebuilds the tree from the entries, and requires every tile the log serves to match the rebuilt one byte for byte, and the rebuilt root to be the checkpoint's. It returns the checkpoint, or names the first file that doesn't match: `tile tile/0/001 does not match entry bundle tile/entries/001`, `tile tile/1/000.p/2 does not match the tiles below it`, a missing tile or bundle, or a bundle with the wrong number of entries. It keeps only the right-hand edge of the tree in memory.
