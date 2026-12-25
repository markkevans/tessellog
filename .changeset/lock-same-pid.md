---
"@tessellog/driver-posix": patch
---

A writer restarted in a container usually has the same process ID and host name as the one that crashed, so it found its own process ID in the lock, decided the holder was alive, and refused to start. A lock naming this process is now treated as stale unless this process actually holds it. A second driver opened in the same process is still refused.
