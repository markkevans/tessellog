# 7. The trust model

*Understanding transparency logs, part 7 of 7. Previous: [The life of an entry](./life-of-an-entry.md). See also: [Glossary](./glossary.md).*

The earlier parts each covered one mechanism. This one puts them together: who has to trust whom, what each check catches, and what is left over.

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

- **Clients trust a few keys, not servers.** A client is configured with the log's verifier key and a witness policy. Everything else, the checkpoint, tiles, bundles and proofs, can come from any server or cache, because the client checks it all.
- **Clients trust that the witnesses they require (the quorum) won't all conspire together.** That is what rules out a split view.
- **Nobody has to trust the storage or the network.** A bad tile or bundle fails a proof, and the client reports it rather than using it.
- **Someone has to look at the entries.** The log proves what was logged. Monitors, and the owners of the keys involved, decide whether it should have been.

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
| Rolling a witness back to an older state | The witness only records a new checkpoint if its last one is unchanged (a compare-and-swap), and checks consistency | [Witnessing](./witnessing.md) |
| Quantum attacks on witness signatures | ML-DSA-44 cosignatures | [Part 3](./checkpoints-and-keys.md) |

## The three ways to check

- **Online, with a client.** `createLogClient` fetches the checkpoint, checks the signatures and the witness quorum, and proves inclusion or consistency from the tiles. Use it in services and installers that can reach the log.
- **Offline, with a tlog proof (experimental).** A [tlog proof](./verifying.md#offline-proofs-experimental) is one file: an entry's inclusion proof plus the cosigned checkpoint. Anyone with the log's key and a witness policy can check it with no network. Use it for downloads, audits and archives.
- **Continuously, with a monitor.** A monitor remembers the last checkpoint it trusted, checks each new one is consistent with it, and proves and inspects every new entry. Use it to watch for entries that shouldn't be there, such as releases you didn't make ([`tessellog monitor`](./cli.md#checking-a-log), [release transparency](./release-transparency.md)).

## What remains

- **A log can refuse or delay entries.** Transparency makes what it publishes accountable. It can't force a log to accept something. Clients that require proofs won't accept an entry the log refuses to publish, so a log that stalls is visible.
- **A log can go offline.** Tiles are static files, so anyone can mirror them, and a migrated log keeps its history ([Operating a log](./operations.md#migrating-a-log)).
- **If all the witnesses in a quorum conspire, they can enable a split view.** Choose witnesses run by independent operators, and require more than one.
- **Somebody must watch, and soon.** A log full of evidence nobody reads protects nobody. A log proves that an entry was published, not that it is true or should be there. Only someone who understands the entries can judge that, and their check only prevents harm if it happens before the harm does. Run a monitor, or make sure the people whose keys are involved do.
- **Logged data is public, forever.** Log commitments, not secrets ([Logging sensitive data](./sensitive-data.md)).

## Where to go next

That is the end of the series. Where to go now depends on what you want to do:
- **Try it out:** [Getting started](./getting-started.md) takes about fifteen minutes.
- **See a complete real-world setup:** a tutorial: [release transparency](./release-transparency.md), [an AI agent audit trail](./agent-audit.md), [a web app audit log](./web-app-audit.md), [a public key directory](./key-directory.md) or [checking records in the browser](./browser.md).
- **Run your own log:** [Choosing a storage driver](./drivers.md), then [Writing a personality](./personalities.md) and [Operating a log](./operations.md).
- **Check someone else's log:** [Verifying and monitoring](./verifying.md).
- **Run a witness for others:** [Witnessing](./witnessing.md#running-a-witness).
- **Look up a term:** the [glossary](./glossary.md).
