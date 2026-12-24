# The tessellog command

`tessellog` is a command-line tool for the common jobs: making keys, running a log or a witness, checking a log from outside, and publishing software releases that users can check. It is the `@tessellog/cli` package. You can use a log without writing any code, and switch to the library later for anything it doesn't cover.

Install it in a project and run it with `npx`:

```sh
npm install --save-dev @tessellog/cli
npx tessellog --help
```

Or install it once for your whole computer, with `npm install --global @tessellog/cli`, and run `tessellog` anywhere. Every command explains itself with `--help`. File paths are relative to the folder you run it in.

## Exit codes

Every command ends with a status code that scripts can act on:

| Code | Means |
|---|---|
| 0 | All is well. |
| 1 | Something is proven wrong: a record isn't in the log, or the log rewrote its history. For `monitor`, this is the alarm. |
| 2 | `proof verify`, `audit` and `release verify` only: the evidence is genuine, but doesn't carry enough witness signatures for your policy. |
| 3 | The command couldn't run: a missing option, a missing file or an unusable key. |

## Keys

```sh
npx tessellog keygen --name example.com/my-log --out my-log
```

Makes a key pair: `my-log.key`, the private key, readable by you alone, and `my-log.pub`, the public verifier key you give to anyone who checks the log. It never overwrites an existing file. The name becomes the log's name, its *origin* ([Keys and signing](./keys-and-signing.md)).

For a witness, `--mldsa` makes an ML-DSA-44 key, designed to resist future quantum computers. `keygen` also prints the key a witness is listed by in a policy (the line starting `as a witness:`).

Wherever a command asks for a public key (`--log-key`, `--log`), you can give the key itself or the file holding it. Private keys are only ever read from files, because anything typed on a command line can be seen by other users of the computer.

## Running a log

```sh
npx tessellog append --storage-dir my-log --private-key my-log.key first.txt second.txt
```

`append` adds each file to the log in the `my-log` folder as one entry, publishes a checkpoint, and exits. It creates the log if the folder is empty, and prints each file's position (its *index*).

```sh
npx tessellog serve --storage-dir my-log --private-key my-log.key
```

`serve` runs the log as a small web server on port 2024 until you stop it with Ctrl-C. A `POST /add` request adds its body as an entry, and the log's files are served for anyone to read ([Writing a personality](./personalities.md) describes the responses).

It listens only on your own computer (`127.0.0.1`) unless you pass `--host` with another address, such as `0.0.0.0` for every network. **Anyone who can reach it can add entries**, so before opening it up, put something in front that decides who may ([Who may add records](./personalities.md#who-may-add-records)).

Both take `--witness-policy FILE`, which publishes checkpoints only once the policy's witnesses have countersigned ([Witnessing](./witnessing.md)).

## Running a witness

```sh
npx tessellog witness --storage-dir witness-state --cosigner-key witness.key --log my-log.pub
```

Runs a witness on port 2025 until stopped. It countersigns checkpoints from the logs given by `--log` (repeat it for several logs), but only if each one shows the log only grew. The `witness-state` folder remembers what it has signed. Back it up, and never restore an older copy, because the witness could then sign a history that goes backwards ([Looking after a witness](./witnessing.md#looking-after-a-witness)).

## Checking a log

These read a log over HTTP (`--url`) or from a folder (`--dir`), and check everything against the log's key (`--log-key`). Add `--policy FILE` to also require the policy's witnesses.

```sh
npx tessellog verify --url https://log.example.com/ --log-key my-log.pub --index 3 entry.txt
```

`verify` checks that `entry.txt` is the entry at position 3. It exits 0 if so, and 1 if not. With `--state FILE`, it remembers the checkpoint it trusted, and refuses a log that later rewrites that history ([Remembering what you trusted](./verifying.md#remembering-what-you-trusted)).

```sh
npx tessellog monitor --url https://log.example.com/ --log-key my-log.pub --state monitor.state
```

`monitor` watches the log until stopped, proving every entry and printing its index and SHA-256 hash. If the log rewrites its history or serves anything that doesn't check out, it prints `ALARM: …` and exits 1, which makes it easy to wire into alerts. `--state FILE` makes it carry on where it left off. `--once` checks once and exits, for running from a scheduler such as cron ([Monitoring](./verifying.md#monitoring)).

## Offline proofs (experimental)

```sh
npx tessellog proof make --url https://log.example.com/ --log-key my-log.pub --index 3 --out entry.tlog-proof
npx tessellog proof verify entry.tlog-proof --log-key my-log.pub --entry entry.txt
```

An offline proof is one file showing that an entry is in a log, which anyone can check with no network. `proof verify` exits 0, 1 or 2 as in the table above. The format is a draft standard, so it may change in a minor release ([Offline proofs](./verifying.md#offline-proofs-experimental)).

## Auditing evidence

```sh
npx tessellog audit evidence.json --log-key log.pub --actor-key agent.pub --policy witnesses.policy
```

Checks an evidence file exported from an audit trail ([`@tessellog/audit-trail`](./agent-audit.md)), with no network: that every event matches its record, was signed by its actor and is in the log, and that no event is missing or repeated. Give `--actor-key` once for each actor whose events the file holds. It exits 0 when everything checks out, 1 when something is proven wrong (and lists every problem), 2 when the witness policy isn't met, and 3 when it couldn't run. The evidence relies on offline proofs, so it is experimental like them.

## Software releases (experimental)

```sh
npx tessellog release publish dist/widget-1.0.0.tar.gz --project example.com/widget --version 1.0.0 \
  --url https://log.example.com/ --log-key log.pub --signer-key release.key --out dist
npx tessellog release verify widget-1.0.0.tar.gz --manifest widget-1.0.0.manifest \
  --proof widget-1.0.0.tlog-proof --publisher-key release.pub --log-key log.pub --policy witnesses.policy
npx tessellog release watch --url https://log.example.com/ --log-key log.pub --publisher-key release.pub \
  --project example.com/widget --published dist --state watch.state --once
```

`publish` signs a *manifest*, a list of the release's files with the SHA-256 hash of each, adds it to the log, and writes the manifest and an offline proof of it next to the files. `verify` checks a download before it is installed, with no network, and exits 0, 1, 2 or 3 as in the table above. `watch` reads the log and prints `ALERT: …` and exits 1 for any release signed with your key that isn't among the manifests you published. [Tutorial: release transparency](./release-transparency.md) walks through all three.

## When you outgrow it

The command covers a log in a folder. For a log on AWS or Cloudflare, your own rules for who may add entries, or your own API, use the library: [Choosing a storage driver](./drivers.md) and [Writing a personality](./personalities.md).
