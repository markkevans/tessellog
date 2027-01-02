# API stability

Every `@tessellog/*` package shares one version number, and all fourteen are released together. Upgrade them together.

tessellog is at version 0.x, so a minor release may still contain breaking changes. Each one is listed in [Upgrading](../../UPGRADING.md), with what to change. From 1.0, tessellog follows [semantic versioning](https://semver.org): a breaking change to anything it promises needs a new major version.

## What an import path promises

What you can rely on depends on the path you import from. [ADR 18](../adr/0018-the-public-api-and-its-subpaths.md) explains why.

| Import path | What it holds | What it promises |
|---|---|---|
| the package name, such as `@tessellog/core` | the API for the package's users | semantic versioning from 1.0 |
| `/driver`, in `@tessellog/appender/driver` | what a storage driver or antispam store implements: `LogDriver`, `AntispamStore` and the errors a driver throws | the same as the package name |
| `/node`, such as `@tessellog/client/node` | the parts that need Node.js, kept out of the main entry point so it runs in browsers and Workers | the same as the package name |
| `/strands` | the adapter for an optional framework, AWS Strands | the same as the package name |
| `/experimental` | features that follow a standard that is still a draft | may change in any minor release |
| `/internal` | helpers that tessellog's own packages share | nothing: it may change in any release |

`/internal` is for tessellog's packages, which depend on each other at exact versions, so each one always runs with the `/internal` it was built against. You can import it, but nothing stops it changing under you in a patch release. If you need something from it, copy it, or [ask for it](./help-and-contributing.md) to be made public.

Experimental features follow standards that are still drafts: offline proofs (tlog-proof), mirrors (tlog-mirror) and subtree proofs. [Status](./concepts.md#status) lists what each covers. When a standard is finalised, its features move to the package name in a minor release, and `/experimental` keeps exporting them until the minor release after that.

## Each package's import paths

| Package | Import paths |
|---|---|
| `@tessellog/core` | the package name, `/experimental`, `/internal` |
| `@tessellog/appender` | the package name, `/driver`, `/internal` |
| `@tessellog/client` | the package name, `/node`, `/experimental` |
| `@tessellog/http` | the package name, `/node` |
| `@tessellog/audit-trail` | the package name, `/node`, `/strands`, `/experimental` |
| `@tessellog/witness`, `@tessellog/cli`, `@tessellog/driver-posix`, `@tessellog/driver-conformance` | the package name, `/experimental` |
| `@tessellog/static-ct` | the package name |
| `@tessellog/driver-aws`, `@tessellog/driver-cloudflare`, `@tessellog/driver-object-store` | the package name |
| `@tessellog/signer-aws-kms` | the package name |

The [`tessellog` command](./cli.md) makes the same promise for its commands, options and exit codes, apart from the experimental ones: `proof`, `audit`, `mirror`, `release`, `serve --mirror`, and the subtree signing `witness` does with an ML-DSA-44 key.

## What is promised about your data

Upgrades never change the files a log publishes. They follow the C2SP tlog-tiles standard, so any tlog-tiles client reads them whatever version wrote them.

Private state, such as the sequencing state in `.state/` and the antispam, witness and mirror stores, is in formats of tessellog's own. Each store records which format it is in ([ADR 19](../adr/0019-versioned-stored-formats.md)):
- From 1.0, every release reads every format that an earlier release of the same major version wrote. The repository keeps a store in each format, and the tests check that the current code opens each one and carries on from it.
- A release that changes a format upgrades each store the first time it opens it, and [Upgrading](../../UPGRADING.md) says so. After that, older releases refuse the store rather than misread it, so take a backup before upgrading if you might want to go back.
- A new major version may stop reading old formats, but only once [Upgrading](../../UPGRADING.md) has said which release to upgrade through first.
