<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/public/logo-dark.svg">
    <img src="./docs/public/logo.svg" alt="" width="96" height="96">
  </picture>
</p>

# tessellog

[![CI](https://github.com/markkevans/tessellog/actions/workflows/ci.yml/badge.svg)](https://github.com/markkevans/tessellog/actions/workflows/ci.yml)

**A TypeScript library for transparency logs: public records that can't be changed or quietly removed, and that anyone can check for themselves.**

A digital signature proves who signed something, but not what else they signed. A **transparency log** closes that gap. Every record goes into a public log that can only grow, and people refuse any record that isn't in it. So nothing can be published in secret, and nothing can be changed later without everyone being able to tell. Use it for software releases, audit trails, records of what an AI system did, or the certificates websites use for HTTPS.

- **Records can't be changed.** Each one gets a permanent place, and anyone can check it with a small proof.
- **History can't be rewritten.** The log only grows, and anyone who checked it before can tell if it changed.
- **Everyone sees the same log.** Independent services called [witnesses](./docs/guides/witnesses-and-split-views.md) countersign its state, so it can't show different people different histories.
- **It's cheap to serve.** Readers download plain files, from a folder, AWS, Cloudflare or any content delivery network (CDN).
- **It runs where your code runs:** Node, Deno, Bun, Cloudflare Workers and browsers.

New to transparency logs? Start with the [Overview](./docs/guides/concepts.md) or [Understanding transparency logs](./docs/guides/transparency-logs.md), which assume no prior knowledge.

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

To keep the log on disk or in the cloud instead of in memory, change the *driver*, the part that decides where a log is stored ([Choosing a storage driver](./docs/guides/drivers.md)). To serve the log over HTTP, add [`@tessellog/http`](./packages/http). Start with **[Getting started](./docs/guides/getting-started.md)**.

## Documentation

**[markkevans.github.io/tessellog](https://markkevans.github.io/tessellog/)** has the guides, the API reference for every package, and the architecture decisions, with search.

- [Overview](./docs/guides/concepts.md): what tessellog is, whether it fits your needs, and which packages you need.
- [Understanding transparency logs](./docs/guides/transparency-logs.md): how it all works, in seven short parts, with a [glossary](./docs/guides/glossary.md).
- [Getting started](./docs/guides/getting-started.md): a log on disk, served over HTTP and checked from outside, in about fifteen minutes.
- [Tutorial: release transparency](./docs/guides/release-transparency.md): a real-world setup, from keys to alerts.
- [Tutorial: an audit trail for an AI agent](./docs/guides/agent-audit.md): private records, signed by the agent, that an auditor checks offline.
- [Tutorial: an audit log for a web app on AWS](./docs/guides/web-app-audit.md): who changed what, kept private in S3, checked by an outside auditor.
- [Tutorial: a public key directory](./docs/guides/key-directory.md): publish users' keys so anyone can check them, and alert users to keys published in their name.
- [Tutorial: checking records in the browser](./docs/guides/browser.md): a web page that checks a record itself, without trusting your server.
- [Keys and signing](./docs/guides/keys-and-signing.md), [storage drivers](./docs/guides/drivers.md), [personalities](./docs/guides/personalities.md), [verifying and monitoring](./docs/guides/verifying.md), [witnessing](./docs/guides/witnessing.md), [antispam](./docs/guides/antispam.md), [sensitive data](./docs/guides/sensitive-data.md), [operations](./docs/guides/operations.md) and [static CT](./docs/guides/static-ct.md).
- [Tessera and Go](./docs/guides/tessera.md): interoperability with Tessera, and its API mapped to tessellog's.

Every TypeScript example in the docs is a type-checked file, and CI fails if an example and its file drift apart.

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
| [`@tessellog/driver-object-store`](./packages/driver-object-store) | Builds a driver for other storage, from any object store plus a small coordinating database. |
| [`@tessellog/driver-conformance`](./packages/driver-conformance) | Test suites that every driver must pass, to check your own. |
| [`@tessellog/witness`](./packages/witness) | Runs a witness, and lets a log ask witnesses to countersign it. |
| [`@tessellog/static-ct`](./packages/static-ct) | Support for Certificate Transparency logs in the static-ct format. |
| [`@tessellog/audit-trail`](./packages/audit-trail) | A tamper-evident audit trail: records stay private, the log holds signed commitments, and an auditor checks the evidence offline. |
| [`@tessellog/cli`](./packages/cli) | The `tessellog` command: make keys, run a log or a witness, and verify and monitor logs. |

All thirteen packages share one version number, so install and upgrade them together.

## Examples

Runnable examples, each tested in CI, are in [`examples/`](./examples). Two show complete real-world uses:
- [`release-transparency`](./examples/release-transparency): publish a project's releases to a witnessed log, check downloads before installing, and get alerted to releases you didn't make. There is a [step-by-step tutorial](./docs/guides/release-transparency.md).
- [`agent-audit`](./examples/agent-audit): a tamper-evident record of what an AI agent did, which an auditor can check offline.

Two more deploy a log to AWS and to Cloudflare. See the [list of examples](./examples/README.md).

For the everyday jobs, there is the [`tessellog` command](./docs/guides/cli.md): make keys, run a log in a folder or a witness, and verify or monitor any log, without writing code.

## Status

tessellog is at version 0.x. It is tested thoroughly, including against Tessera, the Go library it is ported from, but it has not had an independent security audit, and a minor release may still contain breaking changes. Offline proofs (single files that prove a record is in a log, checkable without a network) are experimental. See [Status](./docs/guides/concepts.md#status) for details.

## Specifications

[tlog-tiles](https://c2sp.org/tlog-tiles), [tlog-checkpoint](https://c2sp.org/tlog-checkpoint), [signed-note](https://c2sp.org/signed-note), [tlog-cosignature](https://c2sp.org/tlog-cosignature), [tlog-witness](https://c2sp.org/tlog-witness), [tlog-policy](https://c2sp.org/tlog-policy), [static-ct-api](https://c2sp.org/static-ct-api) (data layer) and [tlog-proof](https://c2sp.org/tlog-proof) (experimental, since the spec is a draft).

## Not yet supported

These are recorded in the [architecture decisions](./docs/adr):
- **Witnessing:** the optional `sign-subtree` endpoint, which lets a witness countersign part of a log.
- **Storage:** drivers for Google Cloud and MySQL.
- **Mirroring:** tools for keeping a copy of someone else's log.
- **Static CT:** RSA keys for Certificate Transparency signatures (ECDSA P-256 keys are supported).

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

The project is built test-first, with 100% coverage, strict TypeScript and no type assertions. See [CONTRIBUTING.md](./CONTRIBUTING.md).

## Origin and licence

tessellog is a TypeScript port of [Tessera](https://github.com/transparency-dev/tessera), and interoperates with it. It is an independent project, not affiliated with or endorsed by the Tessera authors. See [Tessera and Go](./docs/guides/tessera.md).

tessellog is licensed under the [Apache License, Version 2.0](./LICENSE). Attribution to the original Tessera authors is in [NOTICE](./NOTICE).
