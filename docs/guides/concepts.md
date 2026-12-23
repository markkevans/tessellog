# Overview

**tessellog** is a TypeScript library for running a **transparency log**: a public list of records that can only be added to, never changed or removed, and that anyone can check for themselves.

You use it when people need to trust what you published without having to trust you. For example:
- a software project publishing its releases, so users can check a download is genuine and the maintainer can spot a release they didn't make;
- an organisation keeping an audit trail that can't be quietly edited later;
- an AI system recording what it did, so an auditor can check the record afterwards;
- a certificate authority (an organisation that issues the certificates websites use for HTTPS) publishing every certificate it issues.

New to transparency logs? Read [Understanding transparency logs](./transparency-logs.md) first. It explains the ideas in seven short parts, assuming no prior knowledge. Terms in **bold** below are explained there and in the [glossary](./glossary.md).

## What a log promises

A transparency log lets anyone check three things, without trusting the people who run it:
- **This record is in the log**, at a fixed position. It is checked with an [inclusion proof](./merkle-trees-and-proofs.md).
- **Nothing was changed or removed**: the log only ever grew. This is checked with a [consistency proof](./merkle-trees-and-proofs.md).
- **Everyone sees the same log**, not a different version each. This is checked by independent [witnesses](./witnesses-and-split-views.md).

The log publishes a small signed summary of its current state, a [**checkpoint**](./checkpoints-and-keys.md), and every check is made against one.

## The pieces

```mermaid
flowchart LR
  App["Your application<br/>(the personality)"] -->|adds records| Appender["Appender"]
  Appender -->|stores| Driver["Driver<br/>(disk, AWS, Cloudflare)"]
  Witness["Witnesses"] -->|countersign| Appender
  Driver -->|public files| Readers["Clients and monitors<br/>(check the log)"]
```

- **Your application** decides what a record is and who may add one. tessellog calls it the **personality** ([Writing a personality](./personalities.md)).
- **The appender** adds records, builds the log's structure and publishes checkpoints ([part 6](./life-of-an-entry.md)).
- **A driver** decides where the log is stored: a folder on disk, AWS, Cloudflare, or your own storage ([Choosing a storage driver](./drivers.md)).
- **Witnesses** are independent services that countersign each checkpoint, so the log can't show different people different histories ([Witnessing](./witnessing.md)).
- **Clients** check records before trusting them, and **monitors** watch everything the log publishes ([Verifying and monitoring](./verifying.md)).

Anything that reads the log only reads plain files, so a log can be served from any web host, cloud storage or content delivery network (CDN) ([part 5](./tiles.md)).

## Which packages you need

| To… | Install |
|---|---|
| run a log | `@tessellog/appender`, `@tessellog/core` and a driver: `@tessellog/driver-posix` (a folder), `@tessellog/driver-aws` or `@tessellog/driver-cloudflare` |
| let others add records over HTTP | `@tessellog/http` |
| check a log, or someone else's | `@tessellog/client` |
| run a witness, or have your log witnessed | `@tessellog/witness` |
| run a Certificate Transparency log | `@tessellog/static-ct` |
| store a log somewhere else | `@tessellog/driver-object-store`, and test your driver with `@tessellog/driver-conformance` |
| keep a tamper-evident audit trail of private records | `@tessellog/audit-trail` ([AI agent audit trail tutorial](./agent-audit.md)) |
| do the everyday jobs from the command line | `@tessellog/cli`, the [`tessellog` command](./cli.md) |

`@tessellog/core` holds the shared building blocks (hashing, proofs, keys, checkpoints). It and the client also run in browsers, Deno, Bun and Cloudflare Workers. The [API reference](https://markkevans.github.io/tessellog/api/) lists every function.

## Status

tessellog is at version 0.x: usable, but its API may still change. While the version is below 1.0, a minor release (0.5 to 0.6, say) may contain breaking changes. Each one is listed in the packages' changelogs. All thirteen packages share one version, so upgrade them together.

What gives some assurance:
- every line of the code is covered by tests, and *mutation testing* (deliberately breaking the code to check that a test notices) shows the tests catch mistakes;
- on every change, automated checks confirm that its logs, proofs and witnesses work with [Tessera](./tessera.md), the Go library it is ported from, and other Go tools, in both directions;
- the formats follow the published [C2SP specifications](https://c2sp.org).

What to be aware of:
- **It has not had an independent security audit.**
- **Offline proofs (tlog proofs) are experimental**, because their standard is still a draft.

## Is it right for you?

A transparency log fits when people need to check that you published something, and that you didn't publish something else in secret. It is **not** a good fit when:
- **records must be private or deleted later.** Everything in a log is public and permanent. You can log a fingerprint of private data instead ([Logging sensitive data](./sensitive-data.md)).
- **records need to change.** A log only grows. To correct a record, you add a new one.
- **you need to search the records, or look up the current value for a key.** A log is an ordered list, not a database. It can prove that a record is in it, but not that a search found every match, or that a value is the latest one. Keep a database alongside it if you need one. For lookups that must be provable, look at *verifiable maps* ([transparency.dev](https://transparency.dev/verifiable-data-structures/) explains them), which tessellog doesn't provide.
- **nobody will watch it.** A log only exposes misbehaviour that someone looks for. Plan for a monitor ([part 7](./trust-model.md)).

You may not need to run your own log at all:
- **[Sigstore](https://www.sigstore.dev)'s Rekor** is a free public log for software signatures. If you only need to record signatures, use it.
- **[Sigsum](https://www.sigsum.org)** runs public logs of signed checksums (hashes of files).
- **Tessera** is the Go library tessellog is ported from. Choose it for Go services.

tessellog suits you when you want your own log, in TypeScript, stored where you choose.

## Conventions in the API

- **Results instead of exceptions.** Functions that check data from outside, such as signatures, proofs and checkpoints, never throw for bad data. They return `{ ok: true, value }`, or `{ ok: false, error }` with the reason. Mistakes in how your code calls the library, such as an invalid option or a negative index, throw an exception instead, so you find them straight away.
- **Big integers for positions.** Indices and sizes are `bigint`, written like `5n`, because a log can grow beyond the largest safe ordinary number.

## Where to go next

- **Try it:** [Getting started](./getting-started.md) takes about fifteen minutes.
- **Understand it:** [Understanding transparency logs](./transparency-logs.md).
- **See a complete real-world setup:** pick the tutorial closest to what you want to build.

| If you want to… | Follow |
|---|---|
| let users check your software releases, and hear about releases you didn't make | [Release transparency](./release-transparency.md) |
| keep a record of what an AI agent did that an auditor can check | [An audit trail for an AI agent](./agent-audit.md) |
| keep a "who changed what" log for a web app, on AWS | [An audit log for a web app on AWS](./web-app-audit.md) |
| publish people's public keys, and catch keys published in their name | [A public key directory](./key-directory.md) |
| let visitors check a record in their own browser | [Checking records in the browser](./browser.md) |
- **Coming from Tessera:** [Tessera and Go](./tessera.md).
