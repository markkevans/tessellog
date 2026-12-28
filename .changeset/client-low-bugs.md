---
"@tessellog/core": minor
"@tessellog/client": patch
---

`openCheckpoint` also returns `signedNote`, the signed checkpoint exactly as it was given. The client's trust store saves that, so the stored checkpoint matches what the log served byte for byte, even when an unknown witness's signature line comes before the log's. The file trust store takes over a crashed process's lock through a claim file and re-checks the lock before deleting it, so two processes can no longer both take it over and both save. A store whose folder doesn't exist now fails with `cannot lock the trust store PATH: ENOENT …` at once, instead of blaming another process after a second.
