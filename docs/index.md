---
layout: home

hero:
  name: tessellog
  text: Records anyone can check
  tagline: A TypeScript library for transparency logs. Publish records that can't be changed or quietly removed, and that anyone can verify for themselves.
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
  - title: Records can't be changed
    details: Each record gets a permanent place in the log. Anyone can check that a record is there and unaltered, using a small proof.
    link: /guides/merkle-trees-and-proofs
  - title: History can't be rewritten
    details: The log can only grow. Anyone who checked it before can tell if earlier records were changed or removed.
    link: /guides/merkle-trees-and-proofs
  - title: Everyone sees the same log
    details: Independent services called witnesses countersign the log's state, so it can't show different people different histories.
    link: /guides/witnesses-and-split-views
  - title: Cheap to serve, anywhere
    details: Readers download plain files, so a log can be served from a folder, AWS, Cloudflare or any content delivery network (CDN).
    link: /guides/tiles
  - title: Built for real uses
    details: Software releases, audit trails, AI agent records and Certificate Transparency (public logs of website certificates), with worked examples.
    link: /guides/release-transparency
  - title: Checked against the standard
    details: Follows published open standards (from C2SP), and is tested against Tessera, the Go library it is ported from, in both directions.
    link: /guides/tessera
---

## Why a transparency log?

A digital signature proves who signed something. It doesn't show what else they signed. If a signing key is stolen, or a build server is compromised, the attacker's software is signed just as validly as the real thing, and nobody can tell.

A transparency log fixes that by making everything public. Every record goes into a log that can only grow. People who rely on a record refuse it unless it is in the log, and anyone can watch the log. So nothing can be published in secret, and nothing can be quietly changed later. [Read more](/guides/transparency-logs).

## Thirty seconds

```sh
npm install @tessellog/core @tessellog/appender @tessellog/client
```

<!-- snippet: quickstart/memory-log.ts -->
```ts
import { createAppender, createMemoryDriver } from "@tessellog/appender";
import { createLogClient } from "@tessellog/client";
import { generateNoteKey, parseSignerKey, parseVerifierKey } from "@tessellog/core";

const keys = generateNoteKey({ name: "example.com/my-log" });
if (!keys.ok) throw new Error(keys.error);
const signer = parseSignerKey(keys.value.signerKey);
const verifier = parseVerifierKey(keys.value.verifierKey);
if (!signer.ok || !verifier.ok) throw new Error("generated keys did not parse");

const appender = createAppender({
  driver: createMemoryDriver(),
  signer: signer.value,
  checkpointInterval: 100,
});

const entry = new TextEncoder().encode("hello, transparency");
const { index } = await appender.add(entry);
await appender.awaitPublication(index);

const client = createLogClient({
  fetcher: appender.reader,
  origin: "example.com/my-log",
  logVerifier: verifier.value,
});
const latest = await client.latestCheckpoint();
if (!latest.ok) throw new Error(latest.error);
const proved = await client.proveInclusion({ entry, index, checkpoint: latest.value.checkpoint });
if (!proved.ok) throw new Error(proved.error);
console.log(`entry ${index} is in the log`);

await appender.shutdown();
```

This keeps a log in memory, adds a record, and proves the record is there. [Getting started](/guides/getting-started) goes on to keep a log on disk, serve it over HTTP and check it from outside. Running a log for real also needs a safe place for its key, independent [witnesses](/guides/witnessing) and someone watching it: see [Operating a log](/guides/operations).
