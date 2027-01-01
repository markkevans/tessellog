# The tessellog command

`tessellog` is a command-line tool for the common jobs. It makes keys, runs a log or a witness, checks a log from outside, and publishes software releases that your users can check. It comes in the `@tessellog/cli` package. You can run a log without writing any code, and move to the library later for anything the command doesn't cover.

Install it in a project and run it with `npx`:

```sh
npm install --save-dev @tessellog/cli
npx tessellog --help
```

You can also install it once for your whole computer, with `npm install --global @tessellog/cli`, and then run `tessellog` anywhere. Every command explains itself with `--help`. File paths are relative to the folder you run it in.

## Exit codes

Every command ends with a status code your scripts can act on.

| Code | Means |
|---|---|
| 0 | All is well. |
| 1 | Something is proven wrong. A record isn't in the log, or the log rewrote its history. For `monitor`, this is the alarm. |
| 2 | Only from `proof verify`, `audit` and `release verify`. The evidence is genuine but doesn't carry enough witness signatures for your policy. |
| 3 | The command couldn't run, because of a missing option, a missing file or an unusable key. |

## Keys

```sh
npx tessellog keygen --name example.com/my-log --out my-log
```

`keygen` makes a key pair. `my-log.key` is the private key, and only you can read it. `my-log.pub` is the public verifier key, which you give to anyone who checks the log. `keygen` never overwrites an existing file. The name becomes the log's name, or *origin* ([Keys and signing](./keys-and-signing.md)).

For a witness, `--mldsa` makes an ML-DSA-44 key, which is designed to resist future quantum computers. `keygen` also prints the key to use for the witness in a policy, on the line starting `as a witness:`.

Wherever a command asks for a public key (`--log-key`, `--log`), you can give either the key itself or the file holding it. Private keys are only read from files, because anything typed on a command line can be seen by other users of the computer.

## Running a log

```sh
npx tessellog append --storage-dir my-log --private-key my-log.key first.txt second.txt
```

`append` adds each file as one entry to the log in the `my-log` folder, publishes a checkpoint and exits. If the folder is empty, it creates the log. It prints each file's position in the log, its *index*.

```sh
npx tessellog serve --storage-dir my-log --private-key my-log.key
```

`serve` runs the log as a small web server on port 2024 until you stop it with Ctrl-C. A `POST /add` request adds its body as an entry, and anyone can read the log's files from the server. [Writing a personality](./personalities.md) describes the responses.

By default it listens only on your own computer (`127.0.0.1`). Pass `--host` with another address to change that, such as `0.0.0.0` for every network. **Anyone who can reach the server can add entries.** Before you open it up, put something in front of it that decides who may ([Who may add records](./personalities.md#who-may-add-records)).

Both commands take `--witness-policy FILE`. With it, a checkpoint is published only once the policy's witnesses have countersigned it ([Witnessing](./witnessing.md)).

## Running a witness

```sh
npx tessellog witness --storage-dir witness-state --cosigner-key witness.key --log my-log.pub
```

`witness` runs a witness on port 2025 until you stop it. It countersigns checkpoints from the logs you name with `--log`, and you can repeat the option for several logs. It signs a checkpoint only if the log proves it has grown without changing earlier entries. The `witness-state` folder remembers what the witness has signed. Back it up, but never restore an older copy, or the witness could sign a history that goes backwards ([Looking after a witness](./witnessing.md#looking-after-a-witness)). With an ML-DSA-44 key (`keygen --mldsa`) it also signs subtrees, which is experimental ([Signing subtrees](./witnessing.md#signing-subtrees)).

## Running a mirror (experimental)

```sh
npx tessellog mirror --storage-dir mirror-state --cosigner-key mirror.key --log my-log.pub
```

`mirror` runs a [tlog-mirror](https://c2sp.org/tlog-mirror) on port 2026 until you stop it. A mirror keeps its own copy of each log you name with `--log`, and countersigns a checkpoint only once it holds every entry the checkpoint covers. So its signature also says that the log's entries are stored somewhere the log's operator doesn't control. It serves each copy under `/<SHA-256 of the log's name, in hex>/`, and a client reads the log from there as it would from the log itself. Make its key with `keygen`, as for a witness.

The log pushes its entries to the mirror. Give `serve` the mirror's key (the "as a witness" line that `keygen` printed) and its URL, and repeat the option for several mirrors:

```sh
npx tessellog serve --storage-dir my-log --private-key my-log.key --mirror "mirror.example+1a2b3c4d+AQ… http://127.0.0.1:2026/"
```

After each checkpoint it publishes, `serve` sends the mirror the checkpoint and the entries it lacks. Problems are printed and retried with the next checkpoint, and the log carries on regardless.

## Checking a log

These commands read a log over HTTP (`--url`) or from a folder (`--dir`). They check everything against the log's key (`--log-key`). Add `--policy FILE` to require the policy's witnesses as well.

```sh
npx tessellog verify --url https://log.example.com/ --log-key my-log.pub --index 3 entry.txt
```

`verify` checks that `entry.txt` is the entry at position 3. It exits 0 if it is, and 1 if not. With `--state FILE`, it remembers the checkpoint it trusted and refuses a log that later rewrites that history ([Remembering what you trusted](./verifying.md#remembering-what-you-trusted)).

```sh
npx tessellog monitor --url https://log.example.com/ --log-key my-log.pub --state monitor.state
```

`monitor` watches the log until you stop it. It proves every entry and prints its index and SHA-256 hash. If the log rewrites its history or serves anything that doesn't check out, `monitor` prints `ALARM: …` and exits 1, so you can wire it into your alerts. If the log serves a checkpoint older than one it has already checked, with the same history, `monitor` prints a warning and carries on, because a frozen or rolled-back copy isn't proof of tampering. `--state FILE` lets it carry on where it left off. `--once` checks once and exits, for running from a scheduler such as cron ([Monitoring](./verifying.md#monitoring)).

```sh
npx tessellog fsck --url https://log.example.com/ --log-key my-log.pub
```

`fsck` checks the whole log. It reads every entry, rebuilds the hash tiles from them, and compares each one with the tile the log serves, then checks that the entries give the root the checkpoint is signed with. `monitor` with `--state` only reads entries it hasn't seen, so it can miss a tile that is damaged after it checked it, for example by a failing disk or a bad restore from backup. `fsck` checks everything again each time. `fsck` exits 0 if all is well, and 1 if not, naming the first tile or entry bundle that is wrong. It takes as long as downloading the log. `--state FILE` works as it does for `verify`.

## Offline proofs (experimental)

```sh
npx tessellog proof make --url https://log.example.com/ --log-key my-log.pub --index 3 --out entry.tlog-proof
npx tessellog proof verify entry.tlog-proof --log-key my-log.pub --entry entry.txt
```

An offline proof is a single file that shows an entry is in a log. Anyone can check it without a network connection. `proof verify` exits 0, 1 or 2, as in the table above. The format is a draft standard, so it may change in a minor release ([Offline proofs](./verifying.md#offline-proofs-experimental)).

## Auditing evidence

```sh
npx tessellog audit evidence.json --log-key log.pub --actor-key agent.pub --policy witnesses.policy
```

`audit` checks an evidence file exported from an audit trail ([`@tessellog/audit-trail`](./agent-audit.md)), without a network connection. It checks that every event matches its record, was signed by its actor and is in the log. It also checks that no event is missing or repeated. Give `--actor-key` once for each actor whose events are in the file. Add `--require-closed` to fail evidence that doesn't end with the session's closing event, so events can't have been left off the end. Without `--policy`, a passing audit also prints a warning: nothing then shows that the log showed everyone the same history.

It exits with the codes in the table above, and when something is proven wrong it lists every problem it found. The evidence relies on offline proofs, so it's experimental too.

## Software releases (experimental)

```sh
npx tessellog release publish dist/widget-1.0.0.tar.gz --project example.com/widget --version 1.0.0 \
  --url https://log.example.com/ --log-key log.pub --signer-key release.key --out dist
npx tessellog release verify widget-1.0.0.tar.gz --manifest widget-1.0.0.manifest \
  --proof widget-1.0.0.tlog-proof --publisher-key release.pub --log-key log.pub --project example.com/widget --policy witnesses.policy
npx tessellog release watch --url https://log.example.com/ --log-key log.pub --publisher-key release.pub \
  --published dist --state watch.state --once
```

`publish` signs a *manifest* and adds it to the log. A manifest lists the release's files with the SHA-256 hash of each. `publish` then writes the manifest and an offline proof of it next to the files. Before writing anything, it checks the proof as `verify` would: the proof must show the manifest it signed in the log, and meet `--policy` if you give one. If the log hasn't published the manifest yet, or the witnesses haven't cosigned it, `publish` writes nothing and exits 2.

`verify` checks a download before it's installed, without a network connection. It exits 0, 1, 2 or 3, as in the table above.

`watch` reads the log and looks for releases signed with your key that aren't among the manifests you published. If it finds one, it prints `ALERT: …` and exits 1.

[Tutorial: release transparency](./release-transparency.md) walks through all three.

## When you outgrow it

The command covers a log kept in a folder. For a log on AWS or Cloudflare, your own rules for who may add entries, or your own API, use the library. Start with [Choosing a storage driver](./drivers.md) and [Writing a personality](./personalities.md).
