---
"@tessellog/cli": patch
---

A `--help` or `-h` after `--` is a file name, not a request for help, so `tessellog append … -- -h` adds the file `-h`.
