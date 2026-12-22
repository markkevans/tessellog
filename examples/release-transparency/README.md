# release-transparency

Release transparency for a software project, also called binary transparency. It's the idea behind Go's checksum database and Sigsum:
- **The maintainer** signs a manifest of each release (the SHA-256 and size of every file) and logs it. A `.manifest` and a `.tlog-proof` ship next to the downloads.
- **Before installing,** anyone checks a download offline. It must be listed in a manifest signed by the maintainer's key, and the manifest must be in the log, which witnesses have seen.
- **The maintainer watches the log.** Every release signed with their key shows up there, so a stolen key or a compromised build server can't ship a release without the maintainer seeing it.

```sh
pnpm --filter @tessellog/example-release-transparency demo
```

The demo:
1. runs a release log over HTTP, witnessed by a post-quantum (ML-DSA-44) witness;
2. publishes `example.com/widget` 1.2.0;
3. checks four installs:
   - the real download is **verified**;
   - a download altered on a mirror **fails**;
   - a release signed with a stolen key but kept out of the log **fails**;
   - a policy needing a second witness is **incomplete**.
4. has the attacker log the stolen-key release, and the maintainer's watcher **raises an alert**.

It prints a `verify` command you can run yourself on the files it leaves behind.

## The command-line tool

```sh
release-transparency publish dist/widget-1.2.0.tar.gz --project example.com/widget --version 1.2.0 \
  --url https://releases.example.com/ --log-key "$(cat log.pub)" --signer-key release.key --out dist

release-transparency verify widget-1.2.0.tar.gz --manifest widget-1.2.0.manifest --proof widget-1.2.0.tlog-proof \
  --publisher-key "$(cat release.pub)" --log-key "$(cat log.pub)" --policy witnesses.policy

release-transparency watch --url https://releases.example.com/ --log-key "$(cat log.pub)" \
  --publisher-key "$(cat release.pub)" --project example.com/widget --published dist --state watch.state
```

Run it with `pnpm --filter @tessellog/example-release-transparency release-transparency …`.
- `verify` exits with 0 (verified), 1 (failed), 2 (incomplete: the witness policy is not met) or 3 (could not run).
- `watch` exits with 1 on an alert, so cron or CI can page you.

The [release transparency tutorial](../../docs/guides/release-transparency.md) sets up the whole thing from scratch with the other examples.

## Files

- [`src/manifest.ts`](./src/manifest.ts): the manifest, a small text format that is canonical by construction.
- [`src/publish.ts`](./src/publish.ts) and [`src/commands.ts`](./src/commands.ts): publishing over HTTP, and the commands.
- [`src/verify-download.ts`](./src/verify-download.ts): the checks before installing.
- [`src/watch.ts`](./src/watch.ts): the watcher, built on the [`monitor`](../monitor) example.
- [`src/demo.ts`](./src/demo.ts): the end-to-end demo, which the tests also run.

Offline proofs follow the C2SP tlog-proof draft, so they are experimental. See [ADR 13](../../docs/adr/0013-offline-proofs-with-tlog-proof.md).
