---
layout: home

hero:
  name: tessellog
  text: Records anyone can check
  tagline: A TypeScript library for transparency logs, the public, append-only records behind Certificate Transparency and signed software releases.
  image:
    light: /logo.svg
    dark: /logo-dark.svg
    alt: A Merkle tree whose leaves are tiles
  actions:
    - theme: brand
      text: What is this?
      link: /guides/concepts
    - theme: alt
      text: Get started
      link: /guides/getting-started
    - theme: alt
      text: How it works
      link: /guides/transparency-logs
    - theme: alt
      text: GitHub
      link: https://github.com/markkevans/tessellog

features:
  - title: Small, checkable proofs
    details: A reader checks that a record is in the log, and that nothing earlier was altered, with a proof a few hundred bytes long.
    link: /guides/merkle-trees-and-proofs
  - title: One history for everyone
    details: Independent witnesses countersign the log before it is published, so it cannot show one version to you and another to someone else.
    link: /guides/witnesses-and-split-views
  - title: Plain files
    details: A log is a folder of static files, so you can serve it from disk, S3, R2 or any content delivery network.
    link: /guides/tiles
  - title: Runs where your code runs
    details: Node, Deno, Bun, Cloudflare Workers and browsers, with storage on disk, AWS or Cloudflare, or your own.
    link: /guides/drivers
  - title: Built for real uses
    details: Tutorials for software releases, audit trails for AI agents and web apps, key directories and checking records in the browser.
    link: /#tutorials
  - title: Works with Tessera
    details: Follows the open C2SP standards, so your logs, proofs and witnesses work with Tessera, the Go library it was ported from.
    link: /guides/tessera
---

## Why a transparency log?

You need to trust the software and data you rely on. A signature proves who signed something, but it can't tell you what else was signed with the same key. If a signing key is stolen or a build server is compromised, the attacker's software has a perfectly valid signature.

A transparency log makes every signed record public. Records go into a log that can only be added to, and you refuse any record that isn't in it. The key's owner watches the log, so a release, certificate or statement made in their name can't stay hidden. [Read more](/guides/transparency-logs).

## Tutorials

Each tutorial builds one real application, step by step.

| If you want to… | Follow |
|---|---|
| let users check your software releases, and hear about releases you didn't make | [Release transparency](/guides/release-transparency) |
| keep a record of what an AI agent did that an auditor can check | [An audit trail for an AI agent](/guides/agent-audit) |
| keep a "who changed what" log for a web app, on AWS | [An audit log for a web app on AWS](/guides/web-app-audit) |
| publish people's public keys, and catch keys published in their name | [A public key directory](/guides/key-directory) |
| let visitors check a record in their own browser | [Checking records in the browser](/guides/browser) |

## Thirty seconds

```sh
npm install @tessellog/core @tessellog/appender @tessellog/client
```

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

This keeps a log in memory, adds a record and proves the record is there. [Getting started](/guides/getting-started) shows you how to keep the log on disk, serve it over HTTP and check it from outside. When you're ready to run a log for real, read [Operating a log](/guides/operations). You'll need to keep its key safe, add [witnesses](/guides/witnessing) and watch for problems.
