---
"@tessellog/cli": minor
---

`tessellog fsck (--url URL | --dir DIR) --log-key KEY` checks a whole log: it rebuilds every hash tile from the entries, compares each with the tile the log serves, and checks the entries give the checkpoint's root. It takes `--policy`, `--state` and `--origin` as `verify` does, and exits 0 if all is well and 1 if not, naming the first tile or entry bundle that is wrong.
