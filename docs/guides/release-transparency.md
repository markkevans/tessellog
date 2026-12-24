# Tutorial: release transparency

This tutorial sets up **release transparency** for a project called `example.com/widget`. When you finish:
- every release you publish is recorded in a public, witnessed log;
- anyone can check a download before installing it, offline;
- you are alerted if anyone releases software under your key without you.

Everything is done with the [`tessellog` command](./cli.md). You need Node.js 24 or later. Make an empty folder, install the command, and run every step below from that folder:

```sh
mkdir widget-releases && cd widget-releases
npm init -y && npm install --save-dev @tessellog/cli
```

## Why a log?

Signing releases stops anyone without your key from shipping a fake one. It does not help when the key itself is stolen, or when your build server is compromised and signs whatever it is given. The attacker's release is validly signed, and users install it.

A transparency log closes that gap. For each release you publish a signed **manifest**, a list of the release's files with the [hash](./merkle-trees-and-proofs.md#hashes) (fingerprint) of each, and log it. Installers accept a release only if its signed manifest is in the log, and the log can't hide or remove entries. So any release an attacker can get installed is visible to you, and you can watch for it. Witnesses check that everyone sees the same log, so it can't show the attacker's release to some users and hide it from you.

| Attack | What stops it |
|---|---|
| A download altered on a mirror or content delivery network | its hash doesn't match the one in the signed manifest |
| A release signed with a stolen key, kept out of the log | it has no valid [tlog proof](./verifying.md#offline-proofs-experimental) |
| A release signed with a stolen key, put in the log | your watcher raises an alert |
| A log that shows different histories to different people | witnesses cosign only one consistent history |

## 1. Keys

You need three key pairs: one for the log, one for signing releases and one for a witness.

```sh
npx tessellog keygen --name releases.example.com --out log
npx tessellog keygen --name example.com/widget/releases --out release
npx tessellog keygen --name witness.example.com --out witness --mldsa
```

`--mldsa` gives the witness a post-quantum ML-DSA-44 key, which C2SP recommends for new witnesses. In a real deployment the witness belongs to someone else: you would ask an independent witness operator to witness your log. Keep `release.key` wherever you sign releases, such as the automated build system that produces them.

## 2. A witness and the log

Start the witness in a terminal of its own, telling it which log it witnesses. It runs until you stop it with Ctrl-C:

```sh
npx tessellog witness --storage-dir witness-state --cosigner-key witness.key --log log.pub --port 2025
```

Write a [witness policy](./witnesses-and-split-views.md#policies-and-quorums), saying which witnesses must countersign. The log uses it to collect cosignatures, and installers use it to require them:

```sh
printf 'witness W %s http://127.0.0.1:2025/\nquorum W\n' "$(cat witness.pub)" > witnesses.policy
```

Then start the log in another terminal. It publishes a checkpoint only once the witness has cosigned it:

```sh
npx tessellog serve --storage-dir log-dir --private-key log.key --port 2024 --witness-policy witnesses.policy
```

## 3. Publish a release

Build your release files. To follow along, make a stand-in:

```sh
mkdir dist && echo "widget 1.0.0" > dist/widget-1.0.0.tar.gz
```

Then publish them, naming every file in the release:

```sh
npx tessellog release publish dist/widget-1.0.0.tar.gz --project example.com/widget --version 1.0.0 \
  --url http://127.0.0.1:2024/ --log-key log.pub --signer-key release.key --out dist
```

```text
logged at index 0: dist/widget-1.0.0.manifest and dist/widget-1.0.0.tlog-proof
```

This hashes each file and signs a manifest listing them. It logs the manifest, waits until a witnessed checkpoint includes it, and writes two files next to the release:
- `widget-1.0.0.manifest`: the signed manifest.
- `widget-1.0.0.tlog-proof`: an offline proof that the manifest is in the log, in the C2SP [tlog-proof](https://c2sp.org/tlog-proof) format.

> **Experimental.** The tlog-proof format is still a draft standard. Until it is finalised, the format, and the code that reads and writes it, may change in a minor release. Proofs you publish now may need to be regenerated after an upgrade. See [ADR 13](../adr/0013-offline-proofs-with-tlog-proof.md).

Upload both alongside the release files.

## 4. Verify before installing

Your installer, package manager or users check a download before using it:

```sh
npx tessellog release verify dist/widget-1.0.0.tar.gz --manifest dist/widget-1.0.0.manifest \
  --proof dist/widget-1.0.0.tlog-proof --publisher-key release.pub --log-key log.pub --policy witnesses.policy
```

```text
verified: widget-1.0.0.tar.gz is example.com/widget 1.0.0, signed by example.com/widget/releases and logged at index 0 of releases.example.com
```

It needs no network access. The keys and the policy are all it trusts, so ship them with your installer. It exits with:
- 0 when the download is verified;
- 1 when something is proven wrong, such as a changed file, a bad signature or a manifest that isn't in the log;
- 2 when the witness policy isn't met;
- 3 when it could not run.

Refuse to install on anything but 0. To see it catch a tampered download, change the file and verify again:

```sh
echo "backdoored" > dist/widget-1.0.0.tar.gz
npx tessellog release verify dist/widget-1.0.0.tar.gz --manifest dist/widget-1.0.0.manifest \
  --proof dist/widget-1.0.0.tlog-proof --publisher-key release.pub --log-key log.pub --policy witnesses.policy
```

```text
failed: widget-1.0.0.tar.gz does not match the manifest
```

Put the original back (`echo "widget 1.0.0" > dist/widget-1.0.0.tar.gz`) before going on.

## 5. Watch for releases you didn't make

Keep every manifest you publish (here, in `dist`). Then watch the log:

```sh
npx tessellog release watch --url http://127.0.0.1:2024/ --log-key log.pub --publisher-key release.pub \
  --project example.com/widget --published dist --state watch.state --once
```

```text
checked releases.example.com up to size 1: no releases you didn't publish
```

It reads every new entry, proving each one, and checks that the log is consistent with the last checkpoint it trusted. If an entry is a manifest signed with your key that isn't among your published manifests, it prints an alert and exits with 1. To see one, play the attacker: publish a release with your key, but keep its manifest out of `dist`:

```sh
mkdir stolen && echo "backdoored" > stolen/widget-1.0.1.tar.gz
npx tessellog release publish stolen/widget-1.0.1.tar.gz --project example.com/widget --version 1.0.1 \
  --url http://127.0.0.1:2024/ --log-key log.pub --signer-key release.key --out stolen
npx tessellog release watch --url http://127.0.0.1:2024/ --log-key log.pub --publisher-key release.pub \
  --project example.com/widget --published dist --state watch.state --once
```

```text
ALERT: example.com/widget 1.0.1 (log index 1) is signed with your release key, but you did not publish it
```

Run it on a schedule (with cron, or your build system), or without `--once` to keep polling. If it ever alerts, stop using the key, tell your users not to trust it, and warn them about the bad release. The log keeps the bad release visible, so it can't quietly disappear.

## Going further

- **Your own tooling.** The commands are thin wrappers around functions you can import from `@tessellog/cli`: `publishRelease`, `verifyDownload` and `createReleaseWatcher`, plus `formatManifest` and `parseManifest` for the manifest format. An installer written in TypeScript can call `verifyDownload` directly.
- **Production storage.** Serve the log from S3 or R2 rather than a directory. See [Choosing a storage driver](./drivers.md).
- **More witnesses.** Ask several independent witnesses and require, say, two of three. See [Witnessing](./witnessing.md).
- **Monitoring.** Anyone can run a general [monitor](./verifying.md#monitoring) against your log, not just you.
