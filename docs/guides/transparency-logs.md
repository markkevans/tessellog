# 1. What a transparency log is for

*Understanding transparency logs, part 1 of 7. Next: [Merkle trees and proofs](./merkle-trees-and-proofs.md).*

## The problem: signatures don't show what else was signed

A signature proves that the holder of a key signed something. It says nothing about **what else** that key has signed.

Suppose a software project signs its releases. You download version 2.1, the signature checks out, and you install it. But:
- if the signing key was stolen, the thief's malware is signed just as validly;
- if the build server was compromised, it signs whatever it is given;
- if the project is pressured into shipping a special build to one customer, only that customer ever sees it.

In every case the signature verifies, and nobody else can tell. The same problem appears wherever an authority signs statements: certificate authorities issuing TLS certificates, package registries serving modules, identity providers binding keys to names, an AI system reporting what it did.

## The idea: publish everything, in a way that can't be rewritten

A **transparency log** is an append-only list of entries, published so that anyone can check it. The authority puts every statement it makes into the log, and the people who rely on a statement refuse it unless it is in the log.

That changes the attacker's position. To be accepted, a malicious statement must go into the log. Once it is there, everyone who watches the log can see it, including the key's owner. Misbehaviour can't be prevented this way, but it can't be hidden either.

For that to work, the log must make three promises that anyone can check, without trusting the log's operator:

| Promise | What it means | How it is checked |
|---|---|---|
| **Inclusion** | An entry really is in the log, at a given position. | An *inclusion proof* ([part 2](./merkle-trees-and-proofs.md)) |
| **Append-only** | Today's log contains yesterday's log, unchanged, plus new entries at the end. | A *consistency proof* ([part 2](./merkle-trees-and-proofs.md)) |
| **One history** | Everyone sees the same log, not a different version each. | *Witnesses* cosign each checkpoint ([part 4](./witnesses-and-split-views.md)) |

The log's state at any moment is summarised by a small signed **checkpoint** ([part 3](./checkpoints-and-keys.md)): its size and a single *hash* that depends on every entry. A hash is a short fingerprint of some data: change the data at all and the fingerprint changes ([part 2](./merkle-trees-and-proofs.md) explains more). The proofs are checked against checkpoints.

## Who is involved

```mermaid
flowchart LR
  Submitter["Submitter<br/>(e.g. a release pipeline)"] -->|adds entries| Log["Log<br/>(tessellog appender)"]
  Log -->|publishes tiles<br/>and checkpoints| Storage["Static storage<br/>(disk, S3, R2, a CDN)"]
  Witness["Witnesses"] -->|check and cosign<br/>each checkpoint| Log
  Storage --> Client["Clients<br/>(verify before trusting)"]
  Storage --> Monitor["Monitors<br/>(watch every entry)"]
```

- **Submitters** add entries. Who may submit, and what an entry contains, is up to the application built on the log (its *personality*).
- **The log** orders entries, builds the Merkle tree over them, and signs checkpoints. With tessellog, this is the appender and a storage driver.
- **Witnesses** are independent parties. Each one checks that a new checkpoint is consistent with the last one it saw, and cosigns it.
- **Clients** rely on entries. Before trusting one, they check that it is in a checkpoint that the log signed and enough witnesses cosigned.
- **Monitors** read every entry, looking for ones that shouldn't be there, such as a release nobody made or a certificate nobody asked for.

Everything clients and monitors read is a static file. Reads never reach the log's writer, and they can be served from any storage or CDN ([part 5](./tiles.md)).

## Where transparency logs are used

- **Certificate Transparency.** Browsers accept TLS certificates only if they appear in public logs, so a misissued certificate for your domain can be found. tessellog supports the static-ct-api format these logs use ([Static CT](./static-ct.md)).
- **Go's checksum database.** The Go toolchain checks every module download against a log of module hashes, so a module can't be swapped after publication.
- **Sigstore.** Software signatures are recorded in a transparency log, so signing events are public and auditable.
- **Software releases.** Projects log their release manifests so users can check downloads and maintainers can spot releases they didn't make ([tutorial](./release-transparency.md)).
- **Audit trails.** Systems log commitments to what they did, so the record can't be quietly edited later. There are tutorials for [an AI agent](./agent-audit.md) and [a web app](./web-app-audit.md).
- **Key directories.** Services publish their users' public keys, so a key handed out under someone's name can be checked, and its owner can spot one they didn't publish ([tutorial](./key-directory.md)).

## What a transparency log does not do

- **It does not prevent bad entries.** It makes them visible. Someone still has to look: monitors, or the owners of the keys involved.
- **It does not judge entries.** Whether an entry is legitimate is the application's question. The log only proves the entry is there, and in what order.
- **It does not hide entries.** Everything in a public log is public. Sensitive data must be committed to, not logged directly ([Logging sensitive data](./sensitive-data.md)).
- **It does not replace signatures.** The authority still signs its statements. The log makes those signatures accountable.

Next: [how a Merkle tree makes inclusion and append-only checkable](./merkle-trees-and-proofs.md).
