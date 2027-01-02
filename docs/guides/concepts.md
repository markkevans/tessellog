# Overview

**tessellog** is a TypeScript library for running a **transparency log**. A transparency log is a public, tamper-evident record that can only be added to, and anyone can check it.

Use one when people need to trust what you publish without taking your word for it. For example:
- a software project publishes its releases, so users can check a download is genuine and the maintainers spot any release they didn't make;
- an organisation keeps an audit trail that nobody can quietly edit later;
- an AI system records what it did, so an auditor can check it afterwards;
- a certificate authority publishes every certificate it issues for HTTPS websites.

New to transparency logs? Read [Understanding transparency logs](./transparency-logs.md) first. It explains the ideas in seven short parts. Terms in **bold** on this page are also in the [glossary](./glossary.md).

## What a log promises

You can check three things about a log without trusting the people who run it:
- a record is in the log, at a fixed position ([inclusion proofs](./merkle-trees-and-proofs.md));
- nothing in the log has been changed or removed since you last looked ([consistency proofs](./merkle-trees-and-proofs.md));
- you see the same log as everyone else ([witnesses](./witnesses-and-split-views.md)).

You make each check against a [**checkpoint**](./checkpoints-and-keys.md), a short signed statement of the log's current size and contents.

## The pieces

```mermaid
flowchart LR
  App["Your application<br/>(the personality)"] -->|adds records| Appender["Appender"]
  Appender -->|stores| Driver["Driver<br/>(disk, AWS, Cloudflare)"]
  Witness["Witnesses"] -->|countersign| Appender
  Driver -->|public files| Readers["Clients and monitors<br/>(check the log)"]
```

Your application decides what a record is and who can add one. tessellog calls this the **personality** ([Writing a personality](./personalities.md)). It passes records to the **appender**, which gives each one a position, builds the log and publishes checkpoints ([The life of an entry](./life-of-an-entry.md)). The **driver** decides where the log is stored: a folder on disk, AWS, Cloudflare or your own storage ([Choosing a storage driver](./drivers.md)).

If you configure them, **witnesses** countersign each checkpoint before it is published ([Witnessing](./witnessing.md)). **Clients** check records before trusting them, and **monitors** watch everything the log publishes ([Verifying and monitoring](./verifying.md)). Readers only download plain files, so you can serve a log from any web host, cloud storage or content delivery network ([Tiles](./tiles.md)).

## Which packages you need

| To… | Install |
|---|---|
| run a log | `@tessellog/appender`, `@tessellog/core` and a driver: `@tessellog/driver-posix` (a folder), `@tessellog/driver-aws` or `@tessellog/driver-cloudflare` |
| let others add records over HTTP | `@tessellog/http` |
| check your own log or someone else's | `@tessellog/client` |
| run a witness, or have your log witnessed | `@tessellog/witness` |
| run a Certificate Transparency log | `@tessellog/static-ct` |
| store a log somewhere else | `@tessellog/driver-object-store`, and test your driver with `@tessellog/driver-conformance` |
| keep a tamper-evident audit trail of private records | `@tessellog/audit-trail` ([AI agent audit trail tutorial](./agent-audit.md)) |
| do the everyday jobs from the command line | `@tessellog/cli`, the [`tessellog` command](./cli.md) |

`@tessellog/core` has the building blocks the other packages share: hashing, proofs, keys and checkpoints. It runs in browsers, Deno, Bun and Cloudflare Workers, and so does the client. The [API reference](https://markkevans.github.io/tessellog/api/) lists every function.

## Status

tessellog is at version 0.x. You can use it now, but until 1.0 a minor release (0.5 to 0.6, say) may include breaking changes. The [changelog](https://github.com/markkevans/tessellog/blob/main/CHANGELOG.md) lists each one. All fourteen packages share one version number, so upgrade them together. [Versioning and stability](./stability.md) says what each release promises, and which versions get fixes.

The formats follow the published [C2SP specifications](https://c2sp.org), and tessellog's logs, proofs and witnesses work with [Tessera](./tessera.md) and other Go tools in both directions.

tessellog hasn't had an independent security audit yet. Three features are experimental, because their standards are still drafts, and may change in a minor release:

- offline proofs (tlog proofs), and what is built on them: `tessellog proof`, `tessellog release` and audit-trail evidence;
- mirrors (tlog-mirror): `createMirror`, `createMirrorClient`, `startMirroring`, `tessellog mirror` and `tessellog serve --mirror`;
- subtree consistency proofs, which mirrors and witness subtree signing use.

Their functions are imported from `/experimental` paths, such as `@tessellog/core/experimental`, so the import itself says they may change ([Versioning and stability](./stability.md)).

## Is it right for you?

A transparency log fits when people need to check that you published something, and that you didn't publish anything else in secret. It isn't a good fit when:
- **records must stay private, or be deleted later.** Everything in a log is public and permanent. You can log a fingerprint of private data instead, and keep the data elsewhere ([Logging sensitive data](./sensitive-data.md)).
- **records need to change.** A log only grows. To correct a record, you add a new one.
- **you need to search records, or look up the latest value for a key.** A log can prove a record is in it, but it can't prove a search found every match. Keep a database alongside it. If lookups must be provable too, you need a *verifiable map* ([transparency.dev](https://transparency.dev/verifiable-data-structures/) explains them), which tessellog doesn't provide.
- **nobody will watch it.** A log only exposes misbehaviour that someone looks for. Plan for a monitor from the start ([The trust model](./trust-model.md)).

You might not need your own log. [Sigstore](https://www.sigstore.dev)'s Rekor is a free public log for software signatures, and [Sigsum](https://www.sigsum.org) runs public logs of signed file hashes. If you're writing a Go service, use Tessera. tessellog is for when you want your own log, in TypeScript, stored where you choose.

## Conventions in the API

Functions that check data from outside, such as signatures, proofs and checkpoints, don't throw when the data is bad. They return `{ ok: true, value }`, or `{ ok: false, error }` with the reason. If your own code calls the library wrongly, for example with an invalid option or a negative index, it throws, so you find out straight away.

Positions and sizes are `bigint` values, written like `5n`, because a log can outgrow the largest whole number JavaScript can hold exactly.

## Where to go next

- [Getting started](./getting-started.md) takes about fifteen minutes.
- [Understanding transparency logs](./transparency-logs.md) explains how it all works.
- [Tessera and Go](./tessera.md) maps Tessera's API to tessellog's, if you're coming from Go.

To see a complete application, pick the tutorial closest to what you want to build:

| If you want to… | Follow |
|---|---|
| let users check your software releases, and hear about releases you didn't make | [Release transparency](./release-transparency.md) |
| keep a record of what an AI agent did that an auditor can check | [An audit trail for an AI agent](./agent-audit.md) |
| keep a "who changed what" log for a web app, on AWS | [An audit log for a web app on AWS](./web-app-audit.md) |
| publish people's public keys, and catch keys published in their name | [A public key directory](./key-directory.md) |
| let visitors check a record in their own browser | [Checking records in the browser](./browser.md) |
