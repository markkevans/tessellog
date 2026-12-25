---
"@tessellog/cli": minor
---

A release signed with a stolen key under another project name was accepted by `release verify` and missed by `release watch --project`. **Breaking:** `release verify` and `verifyDownload` now require the expected project (`--project NAME`, `project`) and refuse a manifest for any other. `release watch` and `createReleaseWatcher` now alert on every unpublished manifest signed with the key, whatever its project, and no longer take `--project` or `project`.
