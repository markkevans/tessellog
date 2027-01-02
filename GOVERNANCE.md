# Governance

## Maintainers

tessellog has one maintainer:

| Name | GitHub |
|---|---|
| Mark Evans | [markkevans](https://github.com/markkevans) |

The maintainer reviews and merges pull requests, decides what goes into each release and publishes it, handles security reports ([SECURITY.md](./SECURITY.md)) and enforces the [code of conduct](./CODE_OF_CONDUCT.md). The maintainers are the "community leaders" that the code of conduct names.

## How decisions are made

Decisions are made in public, in GitHub issues and pull requests, where anyone can comment. The maintainer decides, and says why. An architectural decision is written up as an ADR in [`docs/adr`](./docs/adr), which records the options considered and the reasons for the choice. What each release promises, and when something may change, is in [Versioning and stability](./docs/guides/stability.md).

Security problems are the exception: they are discussed privately until a fix is released, as [SECURITY.md](./SECURITY.md) explains.

## Becoming a maintainer

Someone who has contributed steadily for a while, with pull requests merged and reviews of other people's changes, may be invited to become a maintainer. You can also ask. A new maintainer is added by a pull request to this file, and gets the rights to merge pull requests and run the release workflow.

Once there is more than one maintainer, they aim to agree. Where they can't, Mark Evans decides. A maintainer who stops taking part can step down, or is moved to a list of past maintainers after a year without activity.

## If the maintainer steps away

If Mark Evans can no longer maintain tessellog, the README and a pinned issue will say so. The repository and the `@tessellog` packages on npm will then either be handed to a new maintainer, or the repository will be archived and the packages marked on npm as no longer maintained.

If the project goes quiet without notice, no one else can release it, and security reports may go unanswered. tessellog is licensed under the Apache License 2.0, so anyone may fork it and carry on, but a fork must be published under a different name on npm.

## Changing this document

This document changes through a pull request, like everything else.
