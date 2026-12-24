# 1. What a transparency log is for

*Understanding transparency logs, part 1 of 7. Next: [Merkle trees and proofs](./merkle-trees-and-proofs.md).*

## The problem: signatures don't show what else was signed

A signature proves that the holder of a key signed something. It tells you nothing about **what else** that key has signed.

Say a software project signs its releases. You download version 2.1, the signature checks out, and you install it. Now consider what could have gone wrong:
- the signing key might have been stolen, and the thief's malware would be signed just as validly;
- the build server might have been compromised, so it signs whatever it's given;
- the project might have been pressured into shipping a special build that only one customer ever sees.

Each time, the signature verifies and nobody else can tell. The same problem turns up wherever an authority signs statements: a certificate authority issuing TLS certificates, a package registry serving modules, an identity provider binding keys to names, or an AI system reporting what it did.

## The idea: publish everything, in a way that can't be rewritten

A **transparency log** is a list of entries that can only be added to. It's published so that anyone can check it. The authority puts every statement it makes into the log. The people who rely on a statement refuse it unless it's in the log.

So a malicious statement has to go into the log to be accepted. Once it's there, anyone who watches the log can see it, including the key's owner. The log doesn't stop misbehaviour, but it makes it visible.

For this to work, the log makes three promises. Anyone can check them without trusting the people who run the log:

| Promise | What it means | How it is checked |
|---|---|---|
| **Inclusion** | An entry really is in the log, at a given position. | An *inclusion proof* ([part 2](./merkle-trees-and-proofs.md)) |
| **Append-only** | Today's log holds yesterday's log, unchanged, with new entries added at the end. | A *consistency proof* ([part 2](./merkle-trees-and-proofs.md)) |
| **One history** | Everyone sees the same log, rather than a different version each. | *Witnesses* cosign each checkpoint ([part 4](./witnesses-and-split-views.md)) |

A **hash** is a short fingerprint of some data. If the data changes at all, the fingerprint changes too ([part 2](./merkle-trees-and-proofs.md) says more). The log sums up its state at any moment in a small signed statement of its size and a single hash that depends on every entry. This statement is called a **checkpoint** ([part 3](./checkpoints-and-keys.md)). You check the proofs against checkpoints.

## Who is involved

```mermaid
flowchart LR
  Submitter["Submitter<br/>(e.g. a release pipeline)"] -->|adds entries| Log["Log<br/>(tessellog appender)"]
  Log -->|publishes tiles<br/>and checkpoints| Storage["Static storage<br/>(disk, S3, R2, a CDN)"]
  Witness["Witnesses"] -->|check and cosign<br/>each checkpoint| Log
  Storage --> Client["Clients<br/>(verify before trusting)"]
  Storage --> Monitor["Monitors<br/>(watch every entry)"]
```

- **Submitters** add entries. The application built on the log decides who may submit and what an entry contains. That application is called the log's *personality*.
- **The log** puts entries in order, builds a Merkle tree over them and signs checkpoints. In tessellog, this is the appender and a storage driver.
- **Witnesses** are independent parties. Each one checks that a new checkpoint is consistent with the last one it saw, and then cosigns it.
- **Clients** rely on entries. Before trusting one, a client checks that it's in a checkpoint the log signed and enough witnesses cosigned.
- **Monitors** read every entry. They look for ones that shouldn't be there, such as a release nobody made or a certificate nobody asked for.

Everything clients and monitors read is a static file. Reads never reach the log's writer, so you can serve them from any storage or CDN ([part 5](./tiles.md)).

## Where transparency logs are used

- Certificate Transparency. Browsers only accept a TLS certificate if it appears in public logs, so a certificate wrongly issued for your domain can be found. tessellog supports the static-ct-api format these logs use ([Static CT](./static-ct.md)).
- Go's checksum database. The Go toolchain checks every module download against a log of module hashes, so nobody can swap a module after it's published.
- Sigstore. It records software signatures in a transparency log, so signing events are public and can be audited.
- Software releases. Projects log their release manifests. Users can check their downloads, and maintainers can spot releases they didn't make ([tutorial](./release-transparency.md)).
- Audit trails. Systems log commitments to what they did, so nobody can quietly edit the record later. There are tutorials for [an AI agent](./agent-audit.md) and [a web app](./web-app-audit.md).
- Key directories. Services publish their users' public keys. Anyone can check a key handed out under someone's name, and its owner can spot one they didn't publish ([tutorial](./key-directory.md)).

## What a transparency log does not do

A log doesn't prevent bad entries. It makes them visible, but someone still has to look. That's the job of monitors, or of the owners of the keys involved.

It doesn't judge entries either. Whether an entry is legitimate is a question for the application. The log only proves the entry is there, and where it sits in the order.

It doesn't hide entries. Everything in a public log is public. For sensitive data, you log a commitment to it instead of the data itself ([Logging sensitive data](./sensitive-data.md)).

And it doesn't replace signatures. The authority still signs its statements. The log holds it to account for what it signed.

Next: [how a Merkle tree makes inclusion and append-only checkable](./merkle-trees-and-proofs.md).
