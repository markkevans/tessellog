# 4. Witnesses and split views

*Understanding transparency logs, part 4 of 7. Previous: [Checkpoints, notes and keys](./checkpoints-and-keys.md). Next: [Tiles: logs as static files](./tiles.md).*

## The attack: a split view

Proofs and signatures stop a log from changing its history in front of you. They don't stop it from keeping **two histories** and showing each to different people.

Suppose a malicious log wants one victim to install a release with hidden malicious code (a *backdoor*), without the maintainer noticing:

```mermaid
flowchart TB
  Log["Malicious log"]
  Log -->|"checkpoint A: size 100, includes the backdoor"| Victim["The victim's installer"]
  Log -->|"checkpoint B: size 100, no backdoor"| Everyone["The maintainer, monitors, everyone else"]
```

Both checkpoints are validly signed. Each history is internally consistent, with valid inclusion and consistency proofs. The victim sees the backdoor in "the log". The maintainer, watching "the log", sees nothing wrong. This is a **split view**, also called a fork, and it can only be caught by comparing checkpoints between people.

## Witnesses compare for everyone

A **witness** is an independent service that remembers the latest checkpoint it has seen for each log it watches. Before it cosigns a new checkpoint, it insists on a consistency proof from the checkpoint it saw last. So a witness cosigns at most one history per log: once it has cosigned checkpoint B, it can never cosign checkpoint A, because A doesn't extend B.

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

The protocol is [C2SP tlog-witness](https://c2sp.org/tlog-witness). If the log claims an old size the witness didn't see, the witness answers with the size it did see (an HTTP 409), and the log retries from there. If the proof fails, the witness refuses.

Clients then require cosignatures from witnesses they trust. To show the victim checkpoint A, the malicious log would need those witnesses to cosign A. They will only do so if A is consistent with everything they have already cosigned, which includes B. So a split view now needs the witnesses to collude.

## Policies and quorums

Which witnesses there are, and which combination of them must countersign (the **quorum**), is set by a **witness policy** ([C2SP tlog-policy](https://c2sp.org/tlog-policy)):

```text
witness W1 witness1.example.com+8c42feec+BIE5dw6o… https://witness1.example.com/
witness W2 witness2.example.org+3a91c0d2+Bm7Qx4ke… https://witness2.example.org/
witness W3 witness3.example.net+5be0a117+BKs2LtV9… https://witness3.example.net/
group two-of-three 2 W1 W2 W3
quorum two-of-three
```

- **The log** uses the policy to know whom to ask. It sends each new checkpoint, all at once, to every witness the quorum refers to, waits for their answers (or a timeout), and by default publishes it only once the quorum is met.
- **Clients** use the same policy, without URLs, to decide whether a checkpoint is witnessed enough to trust.

Groups can be `any`, `all`, or *N* of their members, and can contain other groups, so a policy can express "two of these three, and one of those two".

## What witnesses guarantee, and what they don't

- **They guarantee** that, unless the witnesses in the quorum all conspire together, everyone who requires that quorum sees the same history.
- **They don't check entries.** A witness checks consistency, not content. It cosigns a log full of backdoors happily. Finding those is the monitors' job ([part 7](./trust-model.md)).
- **They don't make the log available.** A witness stores only the latest checkpoint per log, not the entries.

With tessellog, `createWitness` is a complete witness, `openPosixWitnessStore` keeps its state durably, and the appender's `witnessing` option collects cosignatures. Witness keys can be Ed25519 or post-quantum ML-DSA-44 ([part 3](./checkpoints-and-keys.md)). See [Witnessing](./witnessing.md) for the details.

Next: [tiles, and why reads are just static files](./tiles.md).
