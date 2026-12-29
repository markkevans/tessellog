# Getting started

In this guide you'll build a working **transparency log**, a public record that can only be added to. You'll:
1. add a record to a log in memory and prove it's there;
2. make the key your log signs with;
3. keep the log on disk;
4. serve it over HTTP, so others can add to it and read it;
5. check it from outside, the way an independent checker would.

It takes about fifteen minutes. If you'd like to understand the ideas first, read [Understanding transparency logs](./transparency-logs.md). Terms in **bold** are also in the [glossary](./glossary.md).

## What you need

You need Node.js 24 or later. Step 4 also uses curl, which most systems already have.

## Set up a project

Make a folder for your project, and install the packages and `tsx`, which runs TypeScript files directly:

```sh
mkdir my-log-project && cd my-log-project
npm init -y
npm pkg set type=module
npm install @tessellog/core @tessellog/appender @tessellog/client @tessellog/driver-posix
npm install --save-dev tsx @tessellog/cli
```

`npm pkg set type=module` tells Node to treat your files as JavaScript modules, which the examples need. For each step, save the code in a file with the name given and run it with `npx tsx <file>`. Steps 4 and 5 use the `tessellog` command from `@tessellog/cli`, which you run with `npx tessellog`.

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

It prints `entry 0 is in the log`. Here's what the code does.

`generateNoteKey` makes a *key pair*. The log signs with the private key. You give the public key, called the **verifier key**, to anyone who checks the log.

The **appender** adds records to the log. Records in a log are called **entries**. The **driver** decides where the log is stored, in this case in memory.

`add` gives the entry a permanent position in the log, called its **index**. `awaitPublication` waits until the log publishes a signed summary that includes the entry. This summary is called a **checkpoint**.

Finally, a **client** checks the entry with `verifyEntry`. It reads the checkpoint, checks the log's signature and asks for an **inclusion proof**. This is a handful of hashes that show the entry really is in the log. If anything had been changed, the proof would fail.

Functions that check untrusted data, like the client's, don't throw. They return a **result**: `{ ok: true, value }` if all is well, or `{ ok: false, error }` with the reason. That's why the code checks `.ok`.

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
- `my-log.key` is the private key. Only the log should use it, so the file is created readable by your user account alone. Keep it secret and back it up.
- `my-log.pub` is the verifier key. Give it to anyone who wants to check your log.

The key's name, `example.com/my-log`, becomes the log's **origin**. It's the name at the top of every checkpoint. Use a name you control, written like a web address. You can also run `npx tessellog keygen --name example.com/my-log --out my-log` to do the same thing. See [Keys and signing](./keys-and-signing.md) for more.

## 3. A log on disk

The **POSIX driver** keeps your log in an ordinary folder on disk, as the same files a reader downloads. Save this as `disk-log.ts` and run `npx tsx disk-log.ts`:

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

It adds three entries and prints their indices, `[ 0n, 1n, 2n ]` (the `n` means they are big integers). The log is now in the `my-log` folder. Run it again and the new entries get indices 3, 4 and 5, because the log only ever grows.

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

`POST /add` adds an entry. Once the entry is published, which takes about a second with this server's settings, the server replies with its index. Note it: you'll need it in step 5.

`GET /checkpoint` returns the latest checkpoint. It has the log's name, its size and a hash that covers every entry, followed by the log's signature. Your three entries from step 3 are there too, so the size is 4 or more.

Everything else the server sends is a plain file that never changes once it's written. That's why you can serve a log from any web host or content delivery network ([Tiles](./tiles.md)).

## 5. Check it from outside

Anyone with your verifier key can now check your log without trusting your server. `tessellog monitor` does what an independent checker would. Each time it looks, it checks that nothing in the log has changed and proves every new entry is in it. In another terminal, in your project folder, run:

```sh
npx tessellog monitor --url http://127.0.0.1:2024/ --log-key my-log.pub --state monitor.state
```

It proves each entry, then prints its index and a hash of its contents. Add more entries with `curl` and watch them appear. With `--state`, it remembers what it has checked and carries on from there next time. If the log ever rewrote its history, the monitor would print `ALARM: …` and exit with status 1.

To check a single entry, save it to a file and use `verify` with the index that `POST /add` replied with. If you ran step 3 once, that is 3:

```sh
printf 'my fourth entry' > fourth.txt
npx tessellog verify --url http://127.0.0.1:2024/ --log-key my-log.pub --index 3 fourth.txt
```

Every command is described in [The tessellog command](./cli.md).

## Next steps

- Find out how what you've built works: [Understanding transparency logs](./transparency-logs.md).
- Store your log on AWS or Cloudflare: [Choosing a storage driver](./drivers.md).
- Decide who can add entries, and build your own API: [Writing a personality](./personalities.md).
- Have independent witnesses countersign your log: [Witnessing](./witnessing.md).
- Run it for real: [Operating a log](./operations.md).

Or follow a tutorial to build a complete application: [release transparency](./release-transparency.md), [an audit trail for an AI agent](./agent-audit.md), [an audit log for a web app on AWS](./web-app-audit.md), [a public key directory](./key-directory.md) or [checking records in the browser](./browser.md).
