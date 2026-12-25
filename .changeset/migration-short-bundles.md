---
"@tessellog/appender": patch
---

Migration refuses a source entry bundle that holds fewer entries than its width before copying any of it. It used to copy the short bundle and shift every later entry to the wrong index in the target.
