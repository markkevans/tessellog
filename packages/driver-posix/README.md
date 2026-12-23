# @tessellog/driver-posix

[Documentation](https://markkevans.github.io/tessellog/) · [API reference](https://markkevans.github.io/tessellog/api/@tessellog/driver-posix/)

tessellog is a TypeScript library for **transparency logs**: public lists of records that can only grow, and that anyone can check for themselves. New to them? Read the [Overview](https://markkevans.github.io/tessellog/guides/concepts) and the [glossary](https://markkevans.github.io/tessellog/guides/glossary).

Stores a tessellog log in an **ordinary folder on disk** (on Linux, macOS and other Unix-like systems, which is what POSIX means). The public files sit at the paths the standard expects, so any web server can serve the folder.
- Files are written in full or not at all, so a crash never leaves a half-written file.
- After a restart it carries on where it left off, without losing records.
- A lock file stops two programs writing to the same log at once.

It also provides disk-backed stores for antispam (remembering records already logged) and for a witness.

```sh
npm install @tessellog/driver-posix @tessellog/appender
```

<!-- snippet: quickstart/posix-log.ts -->
```ts
import { readFile } from "node:fs/promises";
import { createAppender } from "@tessellog/appender";
import { parseSignerKey } from "@tessellog/core";
import { openPosixDriver } from "@tessellog/driver-posix";

const signer = parseSignerKey((await readFile("my-log.key", "utf8")).trim());
if (!signer.ok) throw new Error(signer.error);

const driver = await openPosixDriver({ root: "./my-log" });
const appender = createAppender({ driver, signer: signer.value });

const added = await Promise.all(
  ["first", "second", "third"].map((text) => appender.add(new TextEncoder().encode(text))),
);
console.log(added.map(({ index }) => index));

await appender.shutdown();
await driver.close();
```

## API

- `openPosixDriver({ root, entriesPath? })` returns a `LogDriver` with `close()`, which releases `.state/lock`.
- `openPosixAntispamStore({ root })` returns a persistent `AntispamStore`.
- `openPosixWitnessStore({ root })` returns a persistent `WitnessStore` with compare-and-swap, plus `close()`.

Serve the directory with any web server, but **not** its `.state/` directory.

Guide: [choosing a storage driver](https://github.com/markkevans/tessellog/blob/main/docs/guides/drivers.md).

## Licence

Apache-2.0. Part of [tessellog](https://github.com/markkevans/tessellog), a TypeScript port of [Tessera](https://github.com/transparency-dev/tessera). See NOTICE for attribution.
