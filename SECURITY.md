# Security

## Reporting a problem

Report security problems privately, through GitHub's private vulnerability reporting: https://github.com/markkevans/tessellog/security/advisories/new (on the repository's **Security** tab, **Report a vulnerability**). Please don't open a public issue or pull request for them.

Tell us:
- which package and version is affected;
- how to reproduce it, ideally as a failing test;
- what someone could do with it.

We'll reply on the report within 7 days and agree a fix and a disclosure date with you, which is at most 90 days after your report. Once a release contains the fix, we publish a GitHub security advisory, with a CVE where one applies. Tell us if you'd like to be credited.

## Supported versions

tessellog is at version 0.x. Fixes go into the next release, and every `@tessellog/*` package shares one version number, so upgrade them all to the newest version to get a fix.

From 1.0, security fixes go into the latest minor release. When a new major version comes out, the previous major version gets security fixes for 6 months more. [Versioning and stability](./docs/guides/stability.md#which-versions-get-fixes) has the details.

## Verifying a release

Every `@tessellog/*` package is published from this repository's `release.yml` through npm trusted publishing, with signed SLSA provenance that says which workflow, commit and repository built it. To check the packages you have installed:

```sh
npm audit signatures
```

It should report verified registry signatures and verified attestations for each `@tessellog/*` package.

Each GitHub Release from 0.13.0 on also carries every package's tarball as npm serves it, with that provenance alongside: `<package>-<version>.tgz.sigstore.json` is the Sigstore bundle, and `<package>-<version>.tgz.intoto.jsonl` its signed in-toto statement. The bundle's certificate names `https://github.com/markkevans/tessellog/.github/workflows/release.yml@refs/heads/main`, and its statement's subject is the tarball's SHA-512.

## What counts

A security problem is anything that lets someone get past the checks a transparency log relies on. For example:
- a client accepts an entry, proof or checkpoint that doesn't verify;
- the appender signs a checkpoint that isn't consistent with one it published before;
- a witness cosigns two checkpoints that tell different histories;
- a private key appears in an error message or a log;
- untrusted input, such as a proof, a tile, a policy or an HTTP request, crashes a process or makes it use unbounded memory or time;
- a request path reaches files outside a log's directory.

A writer whose machine or credentials are compromised can sign anything with the log's key. That is what witnesses and monitors are there to catch, so it isn't a bug in tessellog by itself. Problems in your storage provider or cloud account are out of scope too.

## Reviews

tessellog hasn't had an independent security audit.
