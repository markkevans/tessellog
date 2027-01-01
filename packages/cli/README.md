# @tessellog/cli

[Documentation](https://markkevans.github.io/tessellog/guides/cli) · [API reference](https://markkevans.github.io/tessellog/api/@tessellog/cli/)

Part of [tessellog](https://markkevans.github.io/tessellog/), a TypeScript library for transparency logs. New to transparency logs? Start with the [Overview](https://markkevans.github.io/tessellog/guides/concepts).

This package is the **`tessellog` command**. It does the everyday jobs without any code:

| Command | Does |
|---|---|
| `keygen` | makes a key pair for a log or a witness |
| `append` | adds files to a log kept in a folder |
| `serve` | runs a log over HTTP, kept in a folder |
| `witness` | runs a witness over HTTP |
| `mirror` | runs a tlog-mirror over HTTP, which keeps its own copy of a log (experimental) |
| `monitor` | watches a log, and raises the alarm if it misbehaves |
| `verify` | checks that a file is in a log |
| `fsck` | checks every entry and tile of a log |
| `proof` | makes or checks an offline proof (experimental) |
| `audit` | checks an audit trail's evidence file offline (experimental) |
| `release` | publishes software releases to a log, checks downloads before installing, and watches for releases you didn't make (experimental) |

```sh
npm install --save-dev @tessellog/cli
npx tessellog keygen --name example.com/my-log --out my-log
npx tessellog serve --storage-dir my-log --private-key my-log.key
```

Every command explains itself with `--help`. It exits with 0 when all is well, 1 when something is proven wrong (for `monitor`, the alarm), 2 when `proof verify`, `audit` or `release verify` finds genuine evidence that doesn't meet the witness policy, and 3 when it couldn't run. A *witness* is an independent service that countersigns a log, so everyone sees the same history ([glossary](https://markkevans.github.io/tessellog/guides/glossary)). [The tessellog command](https://markkevans.github.io/tessellog/guides/cli) describes each one.

`serve` lets anyone who can reach it add entries, and listens only on your own computer unless you pass `--host`. Before you open it up, put something in front of it that decides who may add entries ([Who may add records](https://markkevans.github.io/tessellog/guides/personalities#who-may-add-records)).

## Licence

Apache-2.0. Part of [tessellog](https://github.com/markkevans/tessellog), a TypeScript port of [Tessera](https://github.com/transparency-dev/tessera). See NOTICE for attribution.
