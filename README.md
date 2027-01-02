<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/public/logo-dark.svg">
    <img src="./docs/public/logo.svg" alt="" width="96" height="96">
  </picture>
</p>

# tessellog

[![CI](https://github.com/markkevans/tessellog/actions/workflows/ci.yml/badge.svg)](https://github.com/markkevans/tessellog/actions/workflows/ci.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/markkevans/tessellog/badge)](https://scorecard.dev/viewer/?uri=github.com/markkevans/tessellog)
[![npm](https://img.shields.io/npm/v/@tessellog/core)](https://www.npmjs.com/package/@tessellog/core)
[![Socket](https://socket.dev/api/badge/npm/package/@tessellog/core)](https://socket.dev/npm/package/@tessellog/core)

**A TypeScript library for transparency logs.**

You need to trust the software and data you rely on. A signature tells you who signed something, but not what else they signed. If a signing key is stolen, a forged release looks just as genuine as the real one.

A transparency log is a tamper-evident record that can only be added to. You put every release, certificate or statement into the log, and anyone who relies on one checks that it is there first. Nothing can be published in secret, and if anything already in the log is changed, anyone who checked it before can tell. Independent [witnesses](./docs/guides/witnesses-and-split-views.md) make sure everyone sees the same log.

tessellog lets you run your own log in TypeScript. It follows the open [C2SP](https://c2sp.org) standards, works with Tessera, the Go library it was ported from, and stores your log as plain files that you can serve from a folder, AWS, Cloudflare or a content delivery network. It runs in Node, Deno, Bun, Cloudflare Workers and browsers.

New to transparency logs? Start with the [Overview](./docs/guides/concepts.md), or read [Understanding transparency logs](./docs/guides/transparency-logs.md) for the full story.

## Thirty seconds

```sh
npm install @tessellog/core @tessellog/appender @tessellog/client
```

This keeps a log in memory, adds a record and proves it is there:

<!-- snippet: quickstart/memory-log.ts -->
```ts
import { createAppender, createMemoryDriver } from "@tessellog/appender";
import { createLogClient } from "@tessellog/client";
import { generateNoteKey, signerFromKey, verifierFromKey } from "@tessellog/core";

const keys = generateNoteKey({ name: "example.com/my-log" });
if (!keys.ok) throw new Error(keys.error);

const appender = createAppender({
  driver: createMemoryDriver(),
  signer: signerFromKey(keys.value.signerKey),
  checkpointInterval: 100,
});

const entry = new TextEncoder().encode("hello, transparency");
const { index } = await appender.add(entry);
await appender.awaitPublication(index);

const client = createLogClient({
  fetcher: appender.reader,
  logVerifier: verifierFromKey(keys.value.verifierKey),
});
const verified = await client.verifyEntry({ entry, index });
if (!verified.ok) throw new Error(verified.error);
console.log(`entry ${index} is in the log`);

await appender.shutdown();
```

To keep your log on disk or in the cloud, use a different *driver* ([Choosing a storage driver](./docs/guides/drivers.md)). To serve it over HTTP, add [`@tessellog/http`](./packages/http). [Getting started](./docs/guides/getting-started.md) shows you both.

## Documentation

**[markkevans.github.io/tessellog](https://markkevans.github.io/tessellog/)** has the guides, the API reference for every package, and the architecture decisions, with search.

- [Overview](./docs/guides/concepts.md): what tessellog is, whether it fits your needs, and which packages you need.
- [Understanding transparency logs](./docs/guides/transparency-logs.md): how it all works, in seven short parts, with a [glossary](./docs/guides/glossary.md).
- [Getting started](./docs/guides/getting-started.md): a log on disk, served over HTTP and checked from outside, in about fifteen minutes.
- [Tutorial: release transparency](./docs/guides/release-transparency.md): from keys to alerts, start to finish.
- [Tutorial: an audit trail for an AI agent](./docs/guides/agent-audit.md): private records, signed by the agent, that an auditor checks offline.
- [Tutorial: an audit log for a web app on AWS](./docs/guides/web-app-audit.md): who changed what, kept private in S3, checked by an outside auditor.
- [Tutorial: a public key directory](./docs/guides/key-directory.md): publish users' keys so anyone can check them, and alert users to keys published in their name.
- [Tutorial: checking records in the browser](./docs/guides/browser.md): a web page that checks a record itself, without trusting your server.
- [Keys and signing](./docs/guides/keys-and-signing.md), [storage drivers](./docs/guides/drivers.md), [personalities](./docs/guides/personalities.md), [verifying and monitoring](./docs/guides/verifying.md), [witnessing](./docs/guides/witnessing.md), [antispam](./docs/guides/antispam.md), [sensitive data](./docs/guides/sensitive-data.md), [operations](./docs/guides/operations.md), [when things go wrong](./docs/guides/troubleshooting.md) and [static CT](./docs/guides/static-ct.md).
- [Tessera and Go](./docs/guides/tessera.md): interoperability with Tessera, and its API mapped to tessellog's.

## Packages

| Package | What it does |
|---|---|
| [`@tessellog/core`](./packages/core) | The shared building blocks: hashing, proofs, keys, signatures and checkpoints. Runs anywhere, including browsers. |
| [`@tessellog/appender`](./packages/appender) | Adds records to a log and publishes its signed checkpoints. Also handles duplicates, witnesses and clean-up. |
| [`@tessellog/client`](./packages/client) | Checks a log: that records are in it, that it only grew, and that its signatures and witnesses are right. Runs in browsers. |
| [`@tessellog/http`](./packages/http) | Serves a log over HTTP, so others can add records and read it. |
| [`@tessellog/driver-posix`](./packages/driver-posix) | Stores a log in a folder on disk. |
| [`@tessellog/driver-aws`](./packages/driver-aws) | Stores a log on AWS, in S3 and DynamoDB. |
| [`@tessellog/driver-cloudflare`](./packages/driver-cloudflare) | Stores a log on Cloudflare, in R2 and D1. |
| [`@tessellog/signer-aws-kms`](./packages/signer-aws-kms) | Signs a log's checkpoints with a key held in AWS KMS, for ordinary and static-CT logs. |
| [`@tessellog/driver-object-store`](./packages/driver-object-store) | Builds a driver for other storage, from any object store plus a small coordinating database. |
| [`@tessellog/driver-conformance`](./packages/driver-conformance) | Test suites that every driver must pass, to check your own. |
| [`@tessellog/witness`](./packages/witness) | Runs a witness, and lets a log ask witnesses to countersign it. |
| [`@tessellog/static-ct`](./packages/static-ct) | Support for Certificate Transparency logs in the static-ct format. |
| [`@tessellog/audit-trail`](./packages/audit-trail) | A tamper-evident audit trail: records stay private, the log holds signed commitments, and an auditor checks the evidence offline. |
| [`@tessellog/cli`](./packages/cli) | The `tessellog` command: make keys, run a log or a witness, verify and monitor logs, and publish and check software releases. |

All fourteen packages share one version number, so install and upgrade them together.

## Examples

[`examples/`](./examples) has runnable projects. [`agent-audit`](./examples/agent-audit) keeps a tamper-evident record of what an AI agent did. The other two deploy a log to AWS and to Cloudflare ([list of examples](./examples/README.md)).

You don't need to write code for the everyday jobs. The [`tessellog` command](./docs/guides/cli.md) makes keys, runs a log or a witness, checks and monitors logs, and publishes software releases that your users can check before they install them.

## Status

tessellog is at version 0.x, so a minor release may still contain breaking changes. It hasn't had an independent security audit yet. To report a security problem, see [SECURITY.md](./SECURITY.md). Three features are experimental, because the standards behind them are drafts: offline proofs, which let you check a record without a network connection, mirrors, and subtree consistency proofs. See [Status](./docs/guides/concepts.md#status) for details.

Mutation scores, each package tested against its own tests ([Stryker](https://stryker-mutator.io)):

[![core](https://img.shields.io/endpoint?style=flat&label=core&url=https%3A%2F%2Fbadge-api.stryker-mutator.io%2Fgithub.com%2Fmarkkevans%2Ftessellog%2Fmain%3Fmodule%3Dcore)](https://dashboard.stryker-mutator.io/reports/github.com/markkevans/tessellog/main?module=core)
[![client](https://img.shields.io/endpoint?style=flat&label=client&url=https%3A%2F%2Fbadge-api.stryker-mutator.io%2Fgithub.com%2Fmarkkevans%2Ftessellog%2Fmain%3Fmodule%3Dclient)](https://dashboard.stryker-mutator.io/reports/github.com/markkevans/tessellog/main?module=client)
[![witness](https://img.shields.io/endpoint?style=flat&label=witness&url=https%3A%2F%2Fbadge-api.stryker-mutator.io%2Fgithub.com%2Fmarkkevans%2Ftessellog%2Fmain%3Fmodule%3Dwitness)](https://dashboard.stryker-mutator.io/reports/github.com/markkevans/tessellog/main?module=witness)
[![static-ct](https://img.shields.io/endpoint?style=flat&label=static-ct&url=https%3A%2F%2Fbadge-api.stryker-mutator.io%2Fgithub.com%2Fmarkkevans%2Ftessellog%2Fmain%3Fmodule%3Dstatic-ct)](https://dashboard.stryker-mutator.io/reports/github.com/markkevans/tessellog/main?module=static-ct)
[![http](https://img.shields.io/endpoint?style=flat&label=http&url=https%3A%2F%2Fbadge-api.stryker-mutator.io%2Fgithub.com%2Fmarkkevans%2Ftessellog%2Fmain%3Fmodule%3Dhttp)](https://dashboard.stryker-mutator.io/reports/github.com/markkevans/tessellog/main?module=http)
[![appender](https://img.shields.io/endpoint?style=flat&label=appender&url=https%3A%2F%2Fbadge-api.stryker-mutator.io%2Fgithub.com%2Fmarkkevans%2Ftessellog%2Fmain%3Fmodule%3Dappender)](https://dashboard.stryker-mutator.io/reports/github.com/markkevans/tessellog/main?module=appender)
[![driver-posix](https://img.shields.io/endpoint?style=flat&label=driver-posix&url=https%3A%2F%2Fbadge-api.stryker-mutator.io%2Fgithub.com%2Fmarkkevans%2Ftessellog%2Fmain%3Fmodule%3Ddriver-posix)](https://dashboard.stryker-mutator.io/reports/github.com/markkevans/tessellog/main?module=driver-posix)
[![driver-object-store](https://img.shields.io/endpoint?style=flat&label=driver-object-store&url=https%3A%2F%2Fbadge-api.stryker-mutator.io%2Fgithub.com%2Fmarkkevans%2Ftessellog%2Fmain%3Fmodule%3Ddriver-object-store)](https://dashboard.stryker-mutator.io/reports/github.com/markkevans/tessellog/main?module=driver-object-store)
[![driver-aws](https://img.shields.io/endpoint?style=flat&label=driver-aws&url=https%3A%2F%2Fbadge-api.stryker-mutator.io%2Fgithub.com%2Fmarkkevans%2Ftessellog%2Fmain%3Fmodule%3Ddriver-aws)](https://dashboard.stryker-mutator.io/reports/github.com/markkevans/tessellog/main?module=driver-aws)
[![driver-cloudflare](https://img.shields.io/endpoint?style=flat&label=driver-cloudflare&url=https%3A%2F%2Fbadge-api.stryker-mutator.io%2Fgithub.com%2Fmarkkevans%2Ftessellog%2Fmain%3Fmodule%3Ddriver-cloudflare)](https://dashboard.stryker-mutator.io/reports/github.com/markkevans/tessellog/main?module=driver-cloudflare)
[![signer-aws-kms](https://img.shields.io/endpoint?style=flat&label=signer-aws-kms&url=https%3A%2F%2Fbadge-api.stryker-mutator.io%2Fgithub.com%2Fmarkkevans%2Ftessellog%2Fmain%3Fmodule%3Dsigner-aws-kms)](https://dashboard.stryker-mutator.io/reports/github.com/markkevans/tessellog/main?module=signer-aws-kms)
[![audit-trail](https://img.shields.io/endpoint?style=flat&label=audit-trail&url=https%3A%2F%2Fbadge-api.stryker-mutator.io%2Fgithub.com%2Fmarkkevans%2Ftessellog%2Fmain%3Fmodule%3Daudit-trail)](https://dashboard.stryker-mutator.io/reports/github.com/markkevans/tessellog/main?module=audit-trail)
[![cli](https://img.shields.io/endpoint?style=flat&label=cli&url=https%3A%2F%2Fbadge-api.stryker-mutator.io%2Fgithub.com%2Fmarkkevans%2Ftessellog%2Fmain%3Fmodule%3Dcli)](https://dashboard.stryker-mutator.io/reports/github.com/markkevans/tessellog/main?module=cli)

## Specifications

[tlog-tiles](https://c2sp.org/tlog-tiles), [tlog-checkpoint](https://c2sp.org/tlog-checkpoint), [signed-note](https://c2sp.org/signed-note), [tlog-cosignature](https://c2sp.org/tlog-cosignature), [tlog-witness](https://c2sp.org/tlog-witness), [tlog-policy](https://c2sp.org/tlog-policy), [static-ct-api](https://c2sp.org/static-ct-api) (data layer), and, as experimental features because their specs are drafts, [tlog-proof](https://c2sp.org/tlog-proof), [tlog-mirror](https://c2sp.org/tlog-mirror) and subtree consistency proofs from [draft-ietf-plants-merkle-tree-certs](https://datatracker.ietf.org/doc/draft-ietf-plants-merkle-tree-certs/).

## Not yet supported

These are recorded in the [architecture decisions](./docs/adr):
- **Storage:** drivers for Google Cloud and MySQL.
- **Static CT:** RSA keys for Certificate Transparency signatures (ECDSA P-256 keys are supported).

## Feedback and support

- **Bugs:** open a [bug report](https://github.com/markkevans/tessellog/issues/new?template=bug_report.yml). [When things go wrong](./docs/guides/troubleshooting.md) explains each error message.
- **Features:** open a [feature request](https://github.com/markkevans/tessellog/issues/new?template=feature_request.yml).
- **Security problems:** report them privately, as [SECURITY.md](./SECURITY.md) explains, not in a public issue.

[Getting help and contributing](./docs/guides/help-and-contributing.md) has the details.

## For contributors

```sh
pnpm install
docker compose up -d   # Floci (S3 + DynamoDB) for the AWS tests
pnpm test              # or pnpm test:coverage, which requires 100%
pnpm typecheck         # the workspace, plus a browser-safety check of the packages that must run outside Node
pnpm build             # compiles every package to dist/
bash scripts/pack-smoke/run.sh   # installs the packed tarballs into a fresh project
bash interop/run.sh    # checks against Tessera; needs Go
```

See [CONTRIBUTING.md](./CONTRIBUTING.md) for how the project is developed and how to send a pull request. Everyone taking part follows the [code of conduct](./CODE_OF_CONDUCT.md), and [GOVERNANCE.md](./GOVERNANCE.md) says who maintains tessellog and how decisions are made.

## Origin and licence

tessellog is a TypeScript port of [Tessera](https://github.com/transparency-dev/tessera), and interoperates with it. It is an independent project, not affiliated with or endorsed by the Tessera authors. See [Tessera and Go](./docs/guides/tessera.md).

tessellog is licensed under the [Apache License, Version 2.0](./LICENSE). Attribution to the original Tessera authors is in [NOTICE](./NOTICE).
