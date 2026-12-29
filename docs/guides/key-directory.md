# Tutorial: a public key directory

Many systems hand out people's public keys. Others use them to check your signatures, to encrypt messages to you, or to let you sign in. That puts whoever runs the directory in a powerful position. If they hand out a different key under your name, or an attacker inside their systems does, people will trust the impostor. You would never know.

In this tutorial you'll build a key directory on a transparency log. By the end:
- every key the directory publishes is in a public log, and can't be changed or removed later;
- anyone given a key can check that it really was published;
- each user watches the log, and is alerted if a key that isn't theirs is ever published under their name.

Publishing every key in a log, so that a swapped key can be seen, is called **key transparency**. Messaging apps use it to protect their users' keys. The tutorial takes about fifteen minutes, and the only code is two short scripts. If transparency logs are new to you, read [Understanding transparency logs](./transparency-logs.md) first.

## Set up a project

You need Node.js 24 or later.

```sh
mkdir key-directory && cd key-directory
npm init -y
npm pkg set type=module
npm install @tessellog/core @tessellog/client
npm install --save-dev tsx @tessellog/cli
```

## 1. Keys

The directory has its own key, which it signs the log with. Alice is a user with a key pair of her own. Mallory is an attacker who will try to publish a key under Alice's name.

```sh
npx tessellog keygen --name keys.acme.example --out directory
npx tessellog keygen --name alice --out alice
npx tessellog keygen --name alice --out mallory
```

`alice.pub` is the public key the directory will publish for Alice. Mallory's key has the same name and looks just like it, but it belongs to someone else.

## 2. Run the directory's log

In a second terminal, in the same folder, start the log and leave it running:

```sh
npx tessellog serve --storage-dir directory-log --private-key directory.key
```

Anyone can add to this log. That's fine on your own computer. A real directory would only accept keys from users who have proved who they are (see [Who may add records](./personalities.md#who-may-add-records)).

## 3. Publish a key

Each entry in the log is a short piece of JSON that says "this user's key is this". Save this as `publish.ts`:

<!-- snippet: key-directory/publish.ts -->
```ts
import { readFile, writeFile } from "node:fs/promises";

const directory = process.env["DIRECTORY_URL"] ?? "http://127.0.0.1:2024/";
const [user = "", keyFile = ""] = process.argv.slice(2);
const key = (await readFile(keyFile, "utf8")).trim();
const entry = JSON.stringify({ key, published: new Date().toISOString(), user });

const response = await fetch(new URL("add", directory), { method: "POST", body: entry });
if (!response.ok) throw new Error(`the directory refused the entry: ${response.status}`);
const index = (await response.text()).trim();

await writeFile(`${user}-${index}.json`, entry);
console.log(`published ${user}'s key at index ${index}, saved as ${user}-${index}.json`);
```

It sends the entry to the directory at `http://127.0.0.1:2024/`. Set `DIRECTORY_URL` to use another address. Publish Alice's key:

```sh
npx tsx publish.ts alice alice.pub
```

```text
published alice's key at index 0, saved as alice-0.json
```

The entry's position in the log is called its **index**. Here it's `0`. The directory hands out `alice-0.json` and the index `0` to anyone who asks for Alice's key, for example on her profile page.

## 4. Check a key before trusting it

Someone who wants Alice's key gets `alice-0.json` and the index `0` from the directory. Before they use the key, they check that the directory really published it in the log:

```sh
npx tessellog verify --url http://127.0.0.1:2024/ --log-key directory.pub --index 0 alice-0.json
```

```text
verified: alice-0.json is entry 0 of keys.acme.example (checkpoint size 1)
```

Only then do they read the key out of the file and use it. A key that isn't in the log fails this check. So the directory can't quietly hand out a key that Alice could never see.

## 5. Alice watches the log

Checking keys only helps if someone watches what the directory publishes. The person who cares most about Alice's key is Alice. Save this as `watch.ts`. It reads and proves every new entry. If it finds a key under Alice's name that isn't one of hers, it raises an alert:

<!-- snippet: key-directory/watch.ts -->
```ts
import { readFile } from "node:fs/promises";
import { createHttpFetcher, createLogClient, createMonitor } from "@tessellog/client";
import { createFileCheckpointStore } from "@tessellog/client/node";
import { verifierFromKey } from "@tessellog/core";

type Binding = { readonly user: string; readonly key: string };

const jsonIn = (entry: Uint8Array): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(entry));
  } catch {
    return undefined;
  }
};

const bindingIn = (entry: Uint8Array): Binding | undefined => {
  const value = jsonIn(entry);
  if (typeof value !== "object" || value === null || !("user" in value) || !("key" in value)) {
    return undefined;
  }
  const { user, key } = value;
  return typeof user === "string" && typeof key === "string" ? { user, key } : undefined;
};

const directory = process.env["DIRECTORY_URL"] ?? "http://127.0.0.1:2024/";
const [user = "", ...myKeyFiles] = process.argv.slice(2);
const myKeys = new Set(await Promise.all(myKeyFiles.map(async (file) => (await readFile(file, "utf8")).trim())));

let alerts: readonly string[] = [];
const monitor = createMonitor({
  client: createLogClient({
    fetcher: createHttpFetcher({ baseUrl: directory }),
    logVerifier: verifierFromKey(await readFile("directory.pub", "utf8")),
  }),
  trustStore: createFileCheckpointStore({ path: `${user}.state` }),
  onEntry: async ({ index, entry }) => {
    const binding = bindingIn(entry);
    if (binding !== undefined && binding.user === user && !myKeys.has(binding.key)) {
      alerts = [...alerts, `ALERT: entry ${index} publishes a key for ${user} that isn't yours: ${binding.key}`];
    }
  },
});

const polled = await monitor.poll();
if (!polled.ok) {
  console.error(`ALARM: ${polled.error}`);
  process.exit(1);
}
alerts.forEach((alert) => console.error(alert));
console.log(`checked ${polled.value.newEntries} new entries, up to size ${polled.value.checkpoint.size}`);
process.exitCode = alerts.length === 0 ? 0 : 1;
```

```sh
npx tsx watch.ts alice alice.pub
```

```text
checked 1 new entries, up to size 1
```

`createMonitor` does the hard part (see [Monitoring](./verifying.md#monitoring)). It checks that the log has only grown since last time and proves every new entry. It remembers where it got to in `alice.state`. If the directory ever rewrote its history to remove or change an entry, the watcher would stop with `ALARM: …`. Anyone can add to this log, so the watcher skips any entry that isn't a key binding rather than stopping on it.

## 6. Catch an impostor

Now Mallory, perhaps with access to the directory's systems, publishes a key under Alice's name:

```sh
npx tsx publish.ts alice mallory.pub
```

Anyone who checks this key as in step 4 will find that it really is in the log. It passes. This is why Alice watches. The next time her watcher runs:

```sh
npx tsx watch.ts alice alice.pub
```

```text
ALERT: entry 1 publishes a key for alice that isn't yours: alice+0a4544b2+AewJ…
checked 1 new entries, up to size 2
```

It exits with status 1, so you can use it to send Alice a message or alert whoever is on call. The entry stays in the log for good. Mallory's key can't be quietly removed to cover the tracks.

Each alert is raised only once. The watcher moves on after reporting an entry, and the next run checks only newer entries. So act on an alert when it appears. For example, report the bad key and ask the directory to publish a revocation.

Run the watcher regularly from a scheduler, such as cron on Unix. Each user can run their own, or an app can run it for them. When Alice gets a new key, she adds its file to the command: `npx tsx watch.ts alice alice.pub alice-new.pub`.

## What a log can and can't promise here

The log makes every key the directory has ever published visible to everyone, for good. If someone publishes a key under your name, you can see it.

On its own, though, the log can't prove that the key you were given is Alice's *latest* key. A directory could hand you an older key of hers that she has since replaced. Directories deal with this by publishing replacements and revocations, which are entries saying a key must no longer be used. They also watch the log on their users' behalf. Proving the latest value for a name directly needs a different structure, called a **verifiable map**. This is a lookup table whose answers come with proofs. tessellog doesn't provide one (see [Is it right for you?](./concepts.md#is-it-right-for-you)).

## Going further

- Add witnesses. Without them, the directory could show Alice one log and everyone else another, with Mallory's key only in theirs. Independent witnesses countersign the log, so everyone sees the same one. Start the log with `--witness-policy`, and have clients and watchers require the policy. See [Witnessing](./witnessing.md).
- Hand out offline proofs. The directory can give an offline proof with each key, so people can check it without reaching the log. This is experimental. See [Offline proofs](./verifying.md#offline-proofs-experimental).
- Take care with personal data. Everything in the log is public and permanent, and user names are often personal data. Publish names that users have chosen to make public, such as a username. Don't publish private details like an email address. A plain hash of an email address doesn't hide it, because anyone can hash a guess and compare. See [Logging sensitive data](./sensitive-data.md).
