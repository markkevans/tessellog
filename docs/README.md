# tessellog documentation

tessellog is a TypeScript library for **transparency logs**: public records that can't be changed or quietly removed, and that anyone can check for themselves. These docs assume no prior knowledge of transparency logs.

The docs are published at **[markkevans.github.io/tessellog](https://markkevans.github.io/tessellog/)**, with search and an API reference for every package.

## Start here

1. [Overview](./guides/concepts.md): what tessellog is, whether it fits your needs, and which packages you need.
2. [Understanding transparency logs](./guides/transparency-logs.md): a seven-part explanation of how it all works (Merkle trees and proofs, checkpoints and keys, witnesses, tiles, the life of an entry, the trust model) and a [glossary](./guides/glossary.md).
3. [Getting started](./guides/getting-started.md): a log on disk, served over HTTP and checked from outside, in about fifteen minutes.

## Tutorials

- [Release transparency](./guides/release-transparency.md): publish a project's releases to a witnessed log, verify downloads before installing, and get alerted to releases you didn't make.
- [An audit trail for an AI agent](./guides/agent-audit.md): record each step an agent takes, keep the records private, and let an auditor check them offline, including that none is missing.
- [An audit log for a web app on AWS](./guides/web-app-audit.md): record who changed what in a web service, keep the details private in S3, and let an outside auditor check that nothing was changed afterwards. Built and tested locally first, then deployed.
- [A public key directory](./guides/key-directory.md): publish people's public keys in a log, let anyone check a key before trusting it, and alert each person to any key published in their name.
- [Checking records in the browser](./guides/browser.md): a web page that checks a record in the visitor's browser, and remembers what it trusted.

## Guides

| Guide | Read it when you want to… |
|---|---|
| [The tessellog command](./guides/cli.md) | make keys, run a log or a witness, and check logs from the command line |
| [Keys and signing](./guides/keys-and-signing.md) | make the keys a log or witness signs with, and replace them safely |
| [Choosing a storage driver](./guides/drivers.md) | choose where a log is stored: a folder, AWS, Cloudflare or your own storage |
| [Writing a personality](./guides/personalities.md) | decide who may add records and what they contain, and serve the log over HTTP |
| [Verifying and monitoring logs](./guides/verifying.md) | check that records are in a log and that it only grew, hand out offline proofs (experimental), or watch a log |
| [Witnessing](./guides/witnessing.md) | have independent witnesses countersign your log, or run a witness for others |
| [Antispam and deduplication](./guides/antispam.md) | stop the same record being added twice |
| [Logging sensitive data](./guides/sensitive-data.md) | log a stand-in for private records (a salted hash), which proves a record later without making it public |
| [Operating a log](./guides/operations.md) | tune it, back it up, shut it down cleanly, and retire or move a log |
| [Performance](./guides/performance.md) | how fast it adds and checks entries, and how much space a log takes |
| [Static CT](./guides/static-ct.md) | run a Certificate Transparency log, the public logs of website certificates |
| [Tessera and Go](./guides/tessera.md) | move from Tessera, or check what interoperates with it |

## Examples

Every example in [`examples/`](../examples) is a small runnable project inside this repository, with tests that run on every change. The [list of examples](../examples/README.md) says what each one shows.

## Reference

- Each package has a README with its API: [`packages/`](../packages).
- Architectural decisions are recorded in [`docs/adr`](./adr).
- The specifications: [tlog-tiles](https://c2sp.org/tlog-tiles), [tlog-checkpoint](https://c2sp.org/tlog-checkpoint), [signed-note](https://c2sp.org/signed-note), [tlog-cosignature](https://c2sp.org/tlog-cosignature), [tlog-witness](https://c2sp.org/tlog-witness), [tlog-policy](https://c2sp.org/tlog-policy), [static-ct-api](https://c2sp.org/static-ct-api) and [tlog-proof](https://c2sp.org/tlog-proof) (experimental).

## Keeping these docs honest

Every TypeScript example in these guides and in the package READMEs comes from a file in [`docs/snippets`](./snippets). Those files are type-checked with the rest of the workspace, the self-contained ones are run in CI, and a test fails if a code block and its file disagree. After editing a snippet, run `pnpm --filter @tessellog/docs sync` to update the markdown.
