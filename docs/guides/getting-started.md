# Getting started

This guide takes you from nothing to a working **transparency log**: a public, append-only list of records that anyone can check. You will:
1. add a record to a log in memory and prove it is there;
2. make the key that the log signs with;
3. keep a log on disk;
4. serve it over HTTP, so others can add to it and read it;
5. watch it from outside, the way an independent checker would.

It takes about fifteen minutes. If you'd like to understand the ideas first, read [Understanding transparency logs](./transparency-logs.md). Terms in **bold** are also in the [glossary](./glossary.md).

## What you need

- **Node.js 24 or later.**
- For step 4, **curl**, which most systems already have.

## Set up a project

Make a folder for your project, and install the packages and `tsx`, which runs TypeScript files directly:

```sh
mkdir my-log-project && cd my-log-project
npm init -y
npm pkg set type=module
npm install @tessellog/core @tessellog/appender @tessellog/client @tessellog/driver-posix
npm install --save-dev tsx @tessellog/cli
```

`npm pkg set type=module` tells Node to treat your files as modern JavaScript modules, which the examples need. For each step below, save the code in a file with the name given, and run it with `npx tsx <file>`. `@tessellog/cli` is the `tessellog` command, which steps 4 and 5 use, run as `npx tessellog`.

## 1. A log in memory

The quickest way to see the whole cycle is a log that lives only in memory. Save this as `memory-log.ts` and run `npx tsx memory-log.ts`:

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

It prints `entry 0 is in the log`. Here is what happened:
- **A key.** `generateNoteKey` makes a *key pair*: two matching keys, one to sign with and one to check signatures. The log signs with the private half. Anyone checking the log uses the public half, called the **verifier key**.
- **An appender.** The **appender** is the part that adds records (called **entries**) to the log. The **driver** decides where the log is stored: here, in memory.
- **Adding an entry.** `add` gives the entry its permanent position, its **index**. `awaitPublication` waits until the log has published a signed summary that includes it. That summary is called a **checkpoint**.
- **Checking it.** A **client** checks the entry with `verifyEntry`. It reads the checkpoint, checks the log's signature, and asks for an **inclusion proof**: a few hashes that show the entry really is in the log. If anything had been altered, the proof would fail.

Functions that check untrusted data, like the client's, return a **result** rather than throwing: `{ ok: true, value }` when all is well, or `{ ok: false, error }` with the reason. That is why the code checks `.ok`.

## 2. Make the log's key

A real log needs a key that lasts. Save this as `keygen.ts` and run `npx tsx keygen.ts`:

<!-- snippet: quickstart/keygen.ts -->
```ts
import { writeFile } from "node:fs/promises";
import { generateNoteKey } from "@tessellog/core";

const keys = generateNoteKey({ name: "example.com/my-log" });
if (!keys.ok) throw new Error(keys.error);

await writeFile("my-log.key", `${keys.value.signerKey}\n`, { mode: 0o600, flag: "wx" });
await writeFile("my-log.pub", `${keys.value.verifierKey}\n`, { flag: "wx" });
console.log(`verifier key: ${keys.value.verifierKey}`);
```

It writes two files:
- `my-log.key`, the private key. Only the log should be able to read it, so the file is created readable by you alone. Keep it secret and back it up.
- `my-log.pub`, the verifier key. Give it to anyone who wants to check your log.

The key's name, `example.com/my-log`, becomes the log's **origin**: the name at the top of every checkpoint. Use a name you control, in the style of a web address. `npx tessellog keygen --name example.com/my-log --out my-log` does the same thing from the command line. More in [Keys and signing](./keys-and-signing.md).

## 3. A log on disk

A *driver* decides where a log is stored. The **POSIX driver** keeps the log in an ordinary folder on your disk, as the same files a reader downloads. Save this as `disk-log.ts` and run `npx tsx disk-log.ts`:

<!-- snippet: quickstart/posix-log.ts -->
```ts
import { readFile } from "node:fs/promises";
import { createAppender } from "@tessellog/appender";
import { signerFromKey } from "@tessellog/core";
import { openPosixDriver } from "@tessellog/driver-posix";

const driver = await openPosixDriver({ root: "./my-log" });
const appender = createAppender({ driver, signer: signerFromKey(await readFile("my-log.key", "utf8")) });

const added = await Promise.all(
  ["first", "second", "third"].map((text) => appender.add(new TextEncoder().encode(text))),
);
console.log(added.map(({ index }) => index));

await appender.shutdown();
await driver.close();
```

It adds three entries and prints their indices, `[ 0n, 1n, 2n ]` (the `n` means they are big integers). The log is now in the `my-log` folder. Run it again and the new entries get indices 3, 4 and 5: the log only ever grows.

`shutdown()` finishes any work in progress and publishes a final checkpoint, so always wait for it before your program exits. Only one program can write to a log folder at a time. A second one is refused until the first has closed it.

## 4. Serve it over HTTP

To let other people add entries and read the log, you serve it over HTTP. The `tessellog` command has a ready-made server. Serve the log from step 3:

```sh
npx tessellog serve --storage-dir my-log --private-key my-log.key
```

It listens on port 2024, and only on your own computer (`127.0.0.1`). Anyone who can reach it can add entries, so before you open it to others, decide who may add them ([Writing a personality](./personalities.md#who-may-add-records)).

Leave it running, and in another terminal try it:

```sh
curl -X POST --data-binary 'my fourth entry' http://127.0.0.1:2024/add
curl http://127.0.0.1:2024/checkpoint
```

- `POST /add` adds an entry. It answers with the entry's index once the entry is published, which takes about a second with this server's settings.
- `GET /checkpoint` returns the latest checkpoint: the log's name, its size and a hash that covers every entry, then the log's signature.
- Everything else the server sends is a plain file that never changes once written. That is why logs can be served from any web host or content delivery network (CDN) ([part 5](./tiles.md)).

Your three entries from step 3 are there too: the checkpoint shows a size of 4 or more.

## 5. Check it from outside

Anyone with your verifier key can now check the log without trusting your server. `tessellog monitor` does what an independent checker would. Each time it looks, it confirms that the log has only grown (nothing was changed or removed), and proves every new entry is in it. In another terminal, in your project folder:

```sh
npx tessellog monitor --url http://127.0.0.1:2024/ --log-key my-log.pub --state monitor.state
```

It prints each entry's index and a hash of its contents, after proving it. Add more entries with `curl` and watch them appear. `--state` makes it remember what it has checked, so it carries on from there next time. If the log ever rewrote its history, the monitor would stop with an alarm (`ALARM: …`) and exit with status 1.

To check a single entry, save it to a file and use `verify`:

```sh
printf 'my fourth entry' > fourth.txt
npx tessellog verify --url http://127.0.0.1:2024/ --log-key my-log.pub --index 3 fourth.txt
```

Every command is described in [The tessellog command](./cli.md).

## Next steps

- **Understand what you just built:** [Understanding transparency logs](./transparency-logs.md).
- **Use cloud storage** (AWS or Cloudflare): [Choosing a storage driver](./drivers.md).
- **Decide who may add entries**, and build your own API: [Writing a personality](./personalities.md).
- **Have independent witnesses** countersign your checkpoints, so nobody can be shown a different history: [Witnessing](./witnessing.md).
- **Run it for real:** [Operating a log](./operations.md).
- **See a complete real-world setup:** five tutorials, each building one real use: [release transparency](./release-transparency.md), [an audit trail for an AI agent](./agent-audit.md), [an audit log for a web app on AWS](./web-app-audit.md), [a public key directory](./key-directory.md) and [checking records in the browser](./browser.md).
