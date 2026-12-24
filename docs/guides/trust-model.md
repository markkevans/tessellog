# 7. The trust model

*Understanding transparency logs, part 7 of 7. Previous: [The life of an entry](./life-of-an-entry.md). See also: [Glossary](./glossary.md).*

Each earlier part covered one mechanism. This part puts them together. It shows who has to trust whom, what each check catches, and what's left over.

## Who trusts what

```mermaid
flowchart LR
  Client["Client"] -->|"knows the log's key<br/>and a witness policy"| Checks{"checks before trusting"}
  Checks -->|"log signature"| Log["Log"]
  Checks -->|"quorum of cosignatures"| Witnesses["Witnesses"]
  Checks -->|"inclusion and consistency proofs"| Files["Tiles and bundles<br/>(any server, any CDN)"]
  Monitor["Monitors"] -->|"read every entry"| Files
  Monitor -.->|"raise the alarm"| People["Key owners and users"]
```

A [client](./glossary.md) trusts a few keys rather than any server. You configure it with the log's verifier key and a witness [policy](./witnesses-and-split-views.md). Everything else can come from any server or cache, because the client checks it all. That covers the checkpoint, the tiles, the bundles and the proofs.

The client also trusts that the witnesses it requires won't all conspire together. That required set is the [quorum](./witnesses-and-split-views.md), and it's what rules out a split view.

Nobody has to trust the storage or the network. A bad tile or bundle fails a proof, and the client reports it instead of using it.

Someone still has to look at the entries. The log proves what was logged. Monitors, and the owners of the keys involved, decide whether it should have been.

## What each check catches

| Attack | What catches it | Where |
|---|---|---|
| A tampered entry or tile, from any server, mirror or cache | An inclusion proof that no longer reaches the signed root | [Part 2](./merkle-trees-and-proofs.md) |
| An entry removed, changed or reordered after publication | A consistency proof that fails from any earlier checkpoint | [Part 2](./merkle-trees-and-proofs.md) |
| A forged checkpoint | The log's signature | [Part 3](./checkpoints-and-keys.md) |
| A checkpoint from another log | The origin line | [Part 3](./checkpoints-and-keys.md) |
| Different histories for different people (a split view) | Witnesses cosign only one consistent history | [Part 4](./witnesses-and-split-views.md) |
| A statement kept out of the log | Clients refuse anything without a proof of inclusion | [Verifying](./verifying.md) |
| A malicious statement put in the log, for example with a stolen key | Monitors and key owners see every entry | [Release transparency](./release-transparency.md) |
| Rolling a witness back to an older state | The witness records a new checkpoint only if its last one is unchanged (a compare-and-swap), and it checks consistency | [Witnessing](./witnessing.md) |
| Quantum attacks on witness signatures | ML-DSA-44 cosignatures | [Part 3](./checkpoints-and-keys.md) |

## The three ways to check

You can check a log online with a client. `createLogClient` fetches the checkpoint and checks the signatures and the witness quorum. Then it proves inclusion or consistency from the tiles. Use it in services and installers that can reach the log.

You can check offline with a [tlog proof](./verifying.md#offline-proofs-experimental). This is experimental. A tlog proof is one file holding an entry's inclusion proof and the cosigned checkpoint. Anyone with the log's key and a witness policy can check it with no network. Use it for downloads, audits and archives.

You can check continuously with a monitor. A monitor remembers the last checkpoint it trusted and checks that each new one is consistent with it. It also proves and inspects every new entry. Use it to watch for entries that shouldn't be there, such as releases you didn't make ([`tessellog monitor`](./cli.md#checking-a-log), [release transparency](./release-transparency.md)).

## What remains

A log can refuse or delay entries. Transparency holds a log to account for what it publishes, but it can't force the log to accept anything. Clients that require proofs won't accept an entry the log refuses to publish, so you can see when a log stalls.

A log can go offline. Tiles are static files, so anyone can mirror them. A migrated log also keeps its history ([Operating a log](./operations.md#migrating-a-log)).

If all the witnesses in a quorum conspire, they can enable a split view. Choose witnesses run by independent operators, and require more than one.

Somebody must watch, and soon. Evidence protects nobody if nobody reads it. A log proves that an entry was published. It doesn't prove the entry is true or should be there. Only someone who understands the entries can judge that. Their check only prevents harm if it happens before the harm does. Run a monitor, or make sure the people whose keys are involved do.

Logged data is public forever. Log a commitment to sensitive data, never the data itself ([Logging sensitive data](./sensitive-data.md)).

## Where to go next

That's the end of the series. Where you go now depends on what you want to do:
- To try it out, follow [Getting started](./getting-started.md). It takes about fifteen minutes.
- To see a complete real-world setup, pick a tutorial: [release transparency](./release-transparency.md), [an AI agent audit trail](./agent-audit.md), [a web app audit log](./web-app-audit.md), [a public key directory](./key-directory.md) or [checking records in the browser](./browser.md).
- To run your own log, read [Choosing a storage driver](./drivers.md), then [Writing a personality](./personalities.md) and [Operating a log](./operations.md).
- To check someone else's log, read [Verifying and monitoring](./verifying.md).
- To run a witness for others, read [Witnessing](./witnessing.md#running-a-witness).
- To look up a term, use the [glossary](./glossary.md).
