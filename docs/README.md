# tessellog documentation

tessellog is a TypeScript library for building **tile-based transparency logs**. Its logs are append-only and tamper-evident, and anyone can verify them from static files.

The docs are published at **[markkevans.github.io/tessellog](https://markkevans.github.io/tessellog/)**, with search and an API reference for every package.

## Start here

1. [Concepts](./guides/concepts.md): a quick overview of what a transparency log is, the life of an entry, and the packages.
2. [Understanding transparency logs](./guides/transparency-logs.md): a seven-part explanation of how it all works (Merkle trees and proofs, checkpoints and keys, witnesses, tiles, the life of an entry, the trust model) and a [glossary](./guides/glossary.md).
3. [Getting started](./guides/getting-started.md): a working, verified log in about ten minutes.

## Tutorials

- [Release transparency](./guides/release-transparency.md): publish a project's releases to a witnessed log, verify downloads before installing, and get alerted to releases you didn't make.

## Guides

| Guide | Read it when you want to… |
|---|---|
| [Keys and signing](./guides/keys-and-signing.md) | generate keys, rotate them, or sign with more than one key |
| [Choosing a storage driver](./guides/drivers.md) | run on disk, on AWS (S3 + DynamoDB), on Cloudflare (R2 + D1), or on your own storage |
| [Writing a personality](./guides/personalities.md) | put an HTTP API in front of a log and serve it to clients |
| [Verifying and monitoring logs](./guides/verifying.md) | check checkpoints, inclusion and consistency, hand out offline proofs (experimental), or watch a log for misbehaviour |
| [Witnessing](./guides/witnessing.md) | get checkpoints cosigned by witnesses, or run a witness |
| [Antispam and deduplication](./guides/antispam.md) | stop the same entry being logged twice |
| [Logging sensitive data](./guides/sensitive-data.md) | log records that must stay private, with salted commitments you can reveal or delete |
| [Operating a log](./guides/operations.md) | tune batching, shut down cleanly, collect garbage, freeze a log or migrate one |
| [Static CT](./guides/static-ct.md) | build a Certificate Transparency log in the static-ct-api format |
| [Tessera and Go](./guides/tessera.md) | move from Tessera, or check what interoperates with it |

## Examples

Every example in [`examples/`](../examples) is a runnable workspace package with tests. CI runs those tests, so the examples keep working.

| Example | What it shows |
|---|---|
| [`keygen`](../examples/keygen) | generating log and witness keys |
| [`posix-oneshot`](../examples/posix-oneshot) | adding files to a log on disk, then exiting |
| [`http-log`](../examples/http-log) | an HTTP log service on the POSIX driver |
| [`aws-log`](../examples/aws-log) | an HTTP log service on S3 and DynamoDB, whose clients read tiles straight from S3 |
| [`cloudflare-worker`](../examples/cloudflare-worker) | a log on a Cloudflare Worker and Durable Object over R2 and D1 |
| [`witness-server`](../examples/witness-server) | a standalone witness with persistent state |
| [`monitor`](../examples/monitor) | watching a log: consistency between checkpoints, and a proof for every entry |
| [`release-transparency`](../examples/release-transparency) | release transparency for a software project, with a [tutorial](./guides/release-transparency.md) |
| [`agent-audit`](../examples/agent-audit) | a tamper-evident audit trail for an AI agent built with AWS Strands on Claude, with offline evidence an auditor can verify |
| [`tlog-proof`](../examples/tlog-proof) | making and verifying offline proofs that an entry is in a log (experimental) |

## Reference

- Each package has a README with its API: [`packages/`](../packages).
- Architectural decisions are recorded in [`docs/adr`](./adr).
- The specifications: [tlog-tiles](https://c2sp.org/tlog-tiles), [tlog-checkpoint](https://c2sp.org/tlog-checkpoint), [signed-note](https://c2sp.org/signed-note), [tlog-cosignature](https://c2sp.org/tlog-cosignature), [tlog-witness](https://c2sp.org/tlog-witness), [tlog-policy](https://c2sp.org/tlog-policy), [static-ct-api](https://c2sp.org/static-ct-api) and [tlog-proof](https://c2sp.org/tlog-proof) (experimental).

## Keeping these docs honest

Every TypeScript example in these guides and in the package READMEs comes from a file in [`docs/snippets`](./snippets). Those files are type-checked with the rest of the workspace, the self-contained ones are run in CI, and a test fails if a code block and its file disagree. After editing a snippet, run `pnpm --filter @tessellog/docs sync` to update the markdown.
