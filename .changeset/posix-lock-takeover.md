---
"@tessellog/driver-posix": patch
---

Two programs that start at once can no longer both take over a lock left by a crashed writer: a takeover now claims `.state/lock.takeover-<pid>` first and removes the old lock only if it still names the crashed process. A process also recognises its own lock when it opens the same directory by another path, such as a symbolic link, instead of taking it over. This applies to the log driver and to the POSIX witness and mirror stores.
