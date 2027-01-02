# Getting help and contributing

## Getting tessellog

tessellog is published on npm as fourteen `@tessellog/*` packages that share one version number, so install and upgrade them together. Most projects start with three:

```sh
npm install @tessellog/core @tessellog/appender @tessellog/client
```

[Getting started](./getting-started.md) builds a log from there, and the [Overview](./concepts.md) says which other packages you need. The `tessellog` command is in `@tessellog/cli` ([the tessellog command](./cli.md)). Each release's changes are in the [changelog](../../CHANGELOG.md), and [UPGRADING.md](../../UPGRADING.md) says what to change when a release breaks something. The source is on [GitHub](https://github.com/markkevans/tessellog).

## Reporting a bug

Open a [bug report](https://github.com/markkevans/tessellog/issues/new?template=bug_report.yml) on GitHub. It asks for:
- the `@tessellog/*` version and your Node.js version;
- the driver you use, such as POSIX, AWS or Cloudflare;
- what you did, what you expected and what happened, with the exact error message;
- the smallest code or commands that show the problem, if you can.

If it's an error from the appender, client or witness, check [When things go wrong](./troubleshooting.md) first: it explains each message.

## Reporting a security problem

Don't open a public issue. Report it privately on the repository's **Security** tab, under **Report a vulnerability**. [SECURITY.md](../../SECURITY.md) says what to include and what counts as a security problem.

## Suggesting a feature

Open a [feature request](https://github.com/markkevans/tessellog/issues/new?template=feature_request.yml). Say what you're trying to do, not only the change you'd like, since there may be a way to do it already. Things already planned but not built are listed under "Not yet supported" in the [README](../../README.md#not-yet-supported).

## Contributing a change

Changes come in as pull requests on GitHub. [CONTRIBUTING.md](../../CONTRIBUTING.md) explains how to set up, the [requirements for contributions](../../CONTRIBUTING.md#requirements-for-contributions), including the coding standard, and how to send a pull request. For anything larger than a small fix, open an issue first so we can agree the approach before you write it.

Everyone taking part is expected to follow the [code of conduct](../../CODE_OF_CONDUCT.md). [GOVERNANCE.md](../../GOVERNANCE.md) says who maintains tessellog, how decisions are made and what happens if the maintainer steps away.

The documentation is part of the repository too. Every page on this site has an "Edit this page on GitHub" link at the bottom.
