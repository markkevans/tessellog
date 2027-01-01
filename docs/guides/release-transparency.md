# Tutorial: release transparency

In this tutorial you'll set up **release transparency** for a project called `example.com/widget`. By the end:
- every release you publish is recorded in a public log that a witness checks;
- anyone can check a download before installing it, without going online;
- you'll be alerted if someone releases software under your key without you.

You'll do everything with the [`tessellog` command](./cli.md). You need Node.js 24 or later. Make an empty folder, install the command, and run every step from that folder:

```sh
mkdir widget-releases && cd widget-releases
npm init -y && npm install --save-dev @tessellog/cli
```

## Why a log?

Signing your releases stops anyone without your key from shipping a fake one. It doesn't help if the key itself is stolen. Nor does it help if your build server is compromised and signs whatever it's given. Either way, the attacker's release carries a valid signature, and your users install it.

A log helps here. For each release you publish a signed **manifest**. A manifest lists the release's files, with the [hash](./merkle-trees-and-proofs.md#hashes) of each one. A hash is a short fingerprint of a file. You add the manifest to the log. Installers then accept a release only if its signed manifest is in the log, and the log can't hide or remove entries. That means any release an attacker gets installed is visible to you, and you can watch for it. Witnesses check that everyone sees the same log. So the log can't show the attacker's release to some users while hiding it from you. For the general idea, see [Understanding transparency logs](./transparency-logs.md).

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

`--mldsa` gives the witness a post-quantum ML-DSA-44 key. C2SP recommends this kind of key for new witnesses. In a real deployment the witness belongs to someone else, and you'd ask an independent witness operator to witness your log. Keep `release.key` wherever you sign releases, such as the automated build system that produces them.

## 2. A witness and the log

Start the witness in its own terminal, and tell it which log to witness. It runs until you stop it with Ctrl-C:

```sh
npx tessellog witness --storage-dir witness-state --cosigner-key witness.key --log log.pub --port 2025
```

Next, write a [witness policy](./witnesses-and-split-views.md#policies-and-quorums). It says which witnesses must countersign. The log uses it to collect cosignatures, and installers use it to require them:

```sh
printf 'witness W %s http://127.0.0.1:2025/\nquorum W\n' "$(cat witness.pub)" > witnesses.policy
```

Then start the log in another terminal. It publishes a checkpoint only after the witness has cosigned it:

```sh
npx tessellog serve --storage-dir log-dir --private-key log.key --port 2024 --witness-policy witnesses.policy
```

## 3. Publish a release

First, build your release files. To follow along, make a stand-in:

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

The command hashes each file and signs a manifest that lists them. It adds the manifest to the log and waits until a witnessed checkpoint includes it. Then it writes two files next to the release:
- `widget-1.0.0.manifest`: the signed manifest.
- `widget-1.0.0.tlog-proof`: an offline proof that the manifest is in the log, in the C2SP [tlog-proof](https://c2sp.org/tlog-proof) format.

> **Experimental.** The tlog-proof format is still a draft standard. Until it is finalised, the format, and the code that reads and writes it, may change in a minor release. Proofs you publish now may need to be regenerated after an upgrade. See [ADR 13](../adr/0013-offline-proofs-with-tlog-proof.md).

Upload both of them with the release files.

## 4. Verify before installing

Before anyone uses a download, your installer, package manager or users check it:

```sh
npx tessellog release verify dist/widget-1.0.0.tar.gz --manifest dist/widget-1.0.0.manifest \
  --proof dist/widget-1.0.0.tlog-proof --publisher-key release.pub --log-key log.pub --project example.com/widget --policy witnesses.policy
```

```text
verified: widget-1.0.0.tar.gz is example.com/widget 1.0.0, signed by example.com/widget/releases and logged at index 0 of releases.example.com
```

This needs no network access. It trusts only the keys, the policy and the project name, so ship them with your installer. `--project` makes it refuse a manifest for any other project, even one that lists a file with the same name and is signed with the same key. It exits with:
- 0 when the download is verified;
- 1 when something is proven wrong, such as a changed file, a bad signature or a manifest that isn't in the log;
- 2 when the witness policy isn't met;
- 3 when it could not run.

Refuse to install unless it exits with 0. To watch it catch a tampered download, change the file and verify again:

```sh
echo "backdoored" > dist/widget-1.0.0.tar.gz
npx tessellog release verify dist/widget-1.0.0.tar.gz --manifest dist/widget-1.0.0.manifest \
  --proof dist/widget-1.0.0.tlog-proof --publisher-key release.pub --log-key log.pub --project example.com/widget --policy witnesses.policy
```

```text
failed: widget-1.0.0.tar.gz does not match the manifest
```

Put the original back (`echo "widget 1.0.0" > dist/widget-1.0.0.tar.gz`) before going on.

## 5. Watch for releases you didn't make

Keep every manifest you publish. Here they're in `dist`. Then watch the log:

```sh
npx tessellog release watch --url http://127.0.0.1:2024/ --log-key log.pub --publisher-key release.pub \
  --published dist --state watch.state --once
```

```text
checked releases.example.com up to size 1: no releases you didn't publish
```

The watcher reads every new entry and proves each one. It also checks that the log is consistent with the last checkpoint it trusted. If it finds a manifest signed with your key that isn't among your published manifests, under any project name, it prints an alert and exits with 1. If one key signs releases for several projects, keep all their manifests in the published folder. To see this, play the attacker. Publish a release with your key, but keep its manifest out of `dist`:

```sh
mkdir stolen && echo "backdoored" > stolen/widget-1.0.1.tar.gz
npx tessellog release publish stolen/widget-1.0.1.tar.gz --project example.com/widget --version 1.0.1 \
  --url http://127.0.0.1:2024/ --log-key log.pub --signer-key release.key --out stolen
npx tessellog release watch --url http://127.0.0.1:2024/ --log-key log.pub --publisher-key release.pub \
  --published dist --state watch.state --once
```

```text
ALERT: example.com/widget 1.0.1 (log index 1) is signed with your release key, but you did not publish it
```

Run the watcher on a schedule, with cron or your build system. Or leave out `--once` and it keeps polling. If it ever raises an alert, stop using the key, and tell your users not to trust it or the bad release. The bad release stays in the log for everyone to see.

## Going further

- The commands are thin wrappers around functions you can import from `@tessellog/cli/experimental`. These are `publishRelease`, `verifyDownload` and `createReleaseWatcher`, plus `formatManifest` and `parseManifest` for the manifest format. An installer written in TypeScript can call `verifyDownload` directly.
- For production, serve the log from S3 or R2 rather than a directory. See [Choosing a storage driver](./drivers.md).
- Ask several independent witnesses, and require, say, two of three. See [Witnessing](./witnessing.md).
- Anyone can run a general [monitor](./verifying.md#monitoring) against your log, not just you.
