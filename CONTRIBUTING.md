# Contributing to tessellog

Thanks for helping. tessellog aims to be a faithful, well-tested TypeScript port of Tessera, so changes are held to a few firm rules.

## Reporting bugs and suggesting features

Use GitHub Issues:
- **[Bug report](https://github.com/markkevans/tessellog/issues/new?template=bug_report.yml):** give the `@tessellog/*` and Node.js versions, the driver, what you did, what you expected and what happened, the exact error message and, if you can, the smallest code that shows it.
- **[Feature request](https://github.com/markkevans/tessellog/issues/new?template=feature_request.yml):** say what you're trying to do, not only the change you'd like.

Report security problems privately, as [SECURITY.md](./SECURITY.md) explains, never in a public issue.

Everyone taking part is expected to follow the [code of conduct](./CODE_OF_CONDUCT.md). [GOVERNANCE.md](./GOVERNANCE.md) says who maintains tessellog and how decisions are made.

For anything larger than a small fix, open an issue before writing the change, so we can agree the approach first.

## Setting up

```sh
pnpm install
docker compose up -d     # Floci, which emulates S3 and DynamoDB for the AWS tests
pnpm test:coverage       # must stay at 100% on every metric
pnpm typecheck           # the workspace, plus browser-safety for the portable packages
```

The interop suite (`bash interop/run.sh`) needs Go. It checks logs, witnessing, migration and static CT against Tessera in both directions. CI runs it on every push.

## Requirements for contributions

A pull request is accepted when it meets every rule below and CI passes.

### Coding standard

- **ESLint** with typescript-eslint's type-checked recommended rules, configured in [`eslint.config.js`](./eslint.config.js). `pnpm lint` must pass with no errors.
- **TypeScript compiler settings** in [`tsconfig.base.json`](./tsconfig.base.json): `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. `pnpm typecheck` must pass, including the browser check of the packages that must run outside Node.
- **Style:** small, pure functions and immutable data; no comments, so names carry the meaning; early returns rather than nested `if`/`else`; an options object rather than a long list of positional parameters. Follow the code around your change.
- **Commits and pull request titles** follow [Conventional Commits](https://www.conventionalcommits.org/), such as `fix(client): …`.
- **Documentation** is plain, direct UK English, and code in it lives in `docs/snippets` (see [Documentation](#documentation)).
- **Licence:** contributions are under the Apache License 2.0 (see [Licence](#licence)).

### How changes are made

- **Test first.** Every change starts with a failing test that describes the behaviour. Commits follow suit: `test:` (red), then `feat:` or `fix:` (green), then `refactor:` when it adds value.
- **Test behaviour, not implementation.** Test through each package's public API, building test data with factories rather than shared mutable setup.
- **100% coverage** of `packages/*/src` and `examples/*/src`. An uncovered `??` fallback is usually a real bug: treating missing storage as empty has hidden data loss more than once.
- **Strict TypeScript.** No `any`, and no type assertions. Use `Result<T>` for untrusted input, `RangeError` for invalid arguments from our own code, and Zod at trust boundaries such as database rows and options.
- **Expected values come from somewhere independent:** upstream Go vectors, RFC 6962, or an oracle like `node:crypto`. Never from the code under test.
- **Drivers and stores** must pass the suites in `@tessellog/driver-conformance`. A new rule for one driver usually belongs in the shared suite.

[CLAUDE.md](./CLAUDE.md) records the project's gotchas and patterns. Read it before a large change.

## Sending a pull request

1. Fork the repository, and branch from `main`.
2. Make the change so it meets the [requirements](#requirements-for-contributions), and add a changeset if users will notice it (see [Releasing](#releasing)).
3. Run `pnpm lint`, `pnpm typecheck` and `pnpm test:coverage`. Run `bash scripts/pack-smoke/run.sh` too if you changed a `package.json`, and `bash interop/run.sh` if you changed how logs, witnesses or mirrors behave.
4. Open a pull request against `main` that says what changed and why, and links the issue it closes.

Nothing is pushed to `main` directly, including by maintainers. A pull request can merge once CI's Lint, Node 24, Node 26, Interop with Tessera (Go), Docs site builds, and Pack and install checks pass, CodeQL reports no high or critical alert, and every review thread is resolved. Pull requests are squash-merged, so its title becomes the commit's subject: write it as a [Conventional Commit](https://www.conventionalcommits.org/), such as `fix(client): …`.

## Documentation

Code in the guides and package READMEs lives in [`docs/snippets`](./docs/snippets):
1. Edit the snippet file.
2. Run `pnpm --filter @tessellog/docs sync` to update the markdown.

A test fails if they drift, or if a TypeScript block isn't a snippet. Preview the site with `pnpm --filter @tessellog/docs dev`. Its build (`pnpm --filter @tessellog/docs build`) generates the API reference with TypeDoc and fails on dead links. CI runs the build, and pushes to `main` deploy it to GitHub Pages. Write new guides in plain, direct English, and add self-contained snippets to the list the docs test runs.

## Releasing

Each user-visible change adds a changeset (`pnpm changeset`). All packages are released together at the same version. A maintainer publishes by running the **Release** workflow by hand. It runs every gate, applies the changesets, rewrites the root `CHANGELOG.md`, smoke-tests the tarballs, publishes to npm through trusted publishing (no npm token; provenance is automatic), pushes the release commit and tags, and creates a GitHub Release with that version's notes.

The root `CHANGELOG.md` is generated from the packages' changelogs, listing each change once with the packages it touched. Don't edit it by hand: if a package's `CHANGELOG.md` changes, run `pnpm changelog`, or a test fails.

## Licence

By contributing you agree that your contributions are licensed under the [Apache License 2.0](./LICENSE), the same as the rest of the project and as Tessera.
