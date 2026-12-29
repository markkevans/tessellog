# Upgrading

What to change when you upgrade, one section per release that needs it. Each section also heads that release's notes. The [changelog](./CHANGELOG.md) lists every change.

## 0.13.0

Nothing stored needs migrating. Shut down cleanly, upgrade every `@tessellog/*` package together, then check these:

- **Appender options.** Rename `batching.maxSize` to `batching.writeAtSize` and `batching.maxAge` to `batching.writeAtAge`. The old names are now refused when the appender starts, instead of being ignored.
- **Your own `ObjectStore`.** Add `list(prefix)`, which returns every key under the prefix in order. An audit-trail evidence bucket now needs list permission (`s3:ListBucket` on S3), and an `EvidenceObjects` store needs `create`.
- **Your own driver built on core's partial-tile helpers.** Pass the entries path to `partialBundlesPrefix`, `partialPathsOf` and `partialPrefixesOf`; use `entriesPath` for the standard layout.
- **`publishRelease`.** Pass `logVerifier`, and `witnessPolicy` if you use one. It returns a `PublishOutcome`: check `kind` (`published`, `failed` or `incomplete`) instead of `ok`, and read the release from `release`.
- **`tessellog release publish`** exits 2 when the log hasn't published the release yet. Run it again later rather than treating it as a failure.
- **Monitors.** `Poll` now has `stale`. Code that builds a `Poll`, or compares one whole, needs the new field.
- **`LeaseLostError`** no longer takes a message.
- **Scripts reading `tessellog serve`, `witness` or `mirror` errors.** Background errors are now `error: <message>`, without the error's class name.
- **Tests using the in-memory driver or coordinator.** Reading sequenced entries from below the collected size now throws a `RangeError`.
