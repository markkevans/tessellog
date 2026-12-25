---
"@tessellog/appender": patch
"@tessellog/driver-posix": patch
"@tessellog/driver-object-store": patch
---

An `add` still waiting on the antispam store when `shutdown()` began could be sequenced and acknowledged after shutdown returned and the lock was released, so the next writer acknowledged another entry at the same index. The appender now checks again just before an entry is batched, and the POSIX and leased drivers refuse writes after `close()`.
