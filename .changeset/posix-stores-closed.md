---
"@tessellog/driver-posix": patch
---

The POSIX witness and mirror stores refuse every write once closed (`the POSIX witness store is closed`, `the POSIX mirror store is closed`), as the POSIX driver already did. A request still running when a store closed could otherwise write without the lock, racing a new store opened on the same folder.
