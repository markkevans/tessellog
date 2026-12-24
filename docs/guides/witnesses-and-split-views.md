# 4. Witnesses and split views

*Understanding transparency logs, part 4 of 7. Previous: [Checkpoints, notes and keys](./checkpoints-and-keys.md). Next: [Tiles: logs as static files](./tiles.md).*

## The attack: a split view

Proofs and signatures stop a log from changing its history in front of you. They don't stop it keeping **two histories** and showing each one to different people.

Suppose a malicious log wants one victim to install a release with hidden malicious code, without the maintainer noticing. Code like this is called a *backdoor*.

```mermaid
flowchart TB
  Log["Malicious log"]
  Log -->|"checkpoint A: size 100, includes the backdoor"| Victim["The victim's installer"]
  Log -->|"checkpoint B: size 100, no backdoor"| Everyone["The maintainer, monitors, everyone else"]
```

Both checkpoints are validly signed. Each history is consistent on its own, with valid inclusion and consistency proofs. The victim sees the backdoor in "the log". The maintainer watches "the log" and sees nothing wrong. This is called a **split view**, or a fork. The only way to catch it is for people to compare checkpoints.

## Witnesses compare for everyone

A **witness** is an independent service. For each log it watches, it remembers the latest checkpoint it has seen. Before it cosigns a new checkpoint, it asks for a consistency proof from the one it saw last. So a witness cosigns at most one history for each log. Once it has cosigned checkpoint B, it can never cosign checkpoint A, because A doesn't extend B.

```mermaid
sequenceDiagram
  participant Log
  participant Witness
  Log->>Witness: add-checkpoint: new checkpoint (size 120),<br/>consistency proof from size 100
  Note over Witness: is the log's signature valid?<br/>is 100 the size I saw last?<br/>does the proof hold?
  Witness->>Witness: remember size 120 and its root
  Witness-->>Log: cosignature
  Note over Log: publish the checkpoint<br/>once enough witnesses cosign
```

The protocol is [C2SP tlog-witness](https://c2sp.org/tlog-witness). Sometimes the log claims an old size that the witness didn't see. The witness then replies with an HTTP 409 and the size it did see, and the log retries from there. If the proof fails, the witness refuses.

Clients require cosignatures from witnesses they trust. To show the victim checkpoint A, the malicious log would need those witnesses to cosign A. They'll only do that if A is consistent with everything they've already cosigned, and that includes B. So a split view now needs the witnesses to collude.

## Policies and quorums

A **witness policy** lists the witnesses and says which combination of them must cosign. That combination is called the **quorum**. The format is [C2SP tlog-policy](https://c2sp.org/tlog-policy):

```text
witness W1 witness1.example.com+8c42feec+BIE5dw6o… https://witness1.example.com/
witness W2 witness2.example.org+3a91c0d2+Bm7Qx4ke… https://witness2.example.org/
witness W3 witness3.example.net+5be0a117+BKs2LtV9… https://witness3.example.net/
group two-of-three 2 W1 W2 W3
quorum two-of-three
```

The log uses the policy to know whom to ask. It sends each new checkpoint to every witness the quorum refers to, all at once. Then it waits for their answers, or for a timeout. By default it publishes the checkpoint only once the quorum is met.

Clients use the same policy, without the URLs, to decide whether a checkpoint has enough cosignatures to trust.

A group can need `any` of its members, `all` of them, or *N* of them. Groups can also contain other groups. So a policy can say "two of these three, and one of those two".

## What witnesses guarantee, and what they don't

Everyone who requires a quorum sees the same history, unless the witnesses in that quorum all conspire together.

Witnesses don't look at entries. A witness only checks that the log is consistent, so it will happily cosign a log full of backdoors. Finding those is the job of [monitors](./glossary.md) ([part 7](./trust-model.md)).

Witnesses don't keep the log available either. A witness stores only the latest checkpoint for each log, not the entries.

In tessellog, `createWitness` is a complete witness, and `openPosixWitnessStore` keeps its state on disk. The appender's `witnessing` option collects cosignatures. Witness keys can be Ed25519 or post-quantum ML-DSA-44 ([part 3](./checkpoints-and-keys.md)). [Witnessing](./witnessing.md) has the details.

Next: [tiles, and why reads are just static files](./tiles.md).
