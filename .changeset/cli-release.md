---
"@tessellog/cli": minor
---

Add `tessellog release publish|verify|watch` (experimental, as it relies on offline proofs): publish a signed manifest of a release's files to a witnessed log, check a download before installing it with no network, and get alerted to releases signed with your key that you didn't publish. The release-transparency tutorial now runs entirely with `npx tessellog`. The functions behind it (`publishRelease`, `verifyDownload`, `createReleaseWatcher`, `formatManifest` and `parseManifest`) are exported from `@tessellog/cli` for your own tooling. Manifests use the format `tessellog/release/v1`.
