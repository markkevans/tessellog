# Tutorial: a public key directory

Many systems hand out people's public keys: to check their signatures, to encrypt messages to them, or to let them sign in. Whoever runs the directory is in a powerful position. If they, or an attacker inside their systems, hand out a different key under your name, people will trust the impostor, and you would never know.

This tutorial builds a key directory on a transparency log. When you finish:
- every key the directory publishes is in a public log, where it can't be changed or removed later;
- anyone given a key can check that it really was published;
- each user watches the log, and is alerted if a key is ever published under their name that isn't theirs.

This is the idea behind *key transparency* (publishing every key in a log so that substitutions can be seen), which messaging apps use to protect their users' keys. It takes about fifteen minutes and needs no code beyond two short scripts. If transparency logs are new to you, read [Understanding transparency logs](./transparency-logs.md) first.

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

The directory has its own key, which signs the log. Alice is a user, with a key pair of her own. Mallory is an attacker who will try to publish a key under Alice's name.

```sh
npx tessellog keygen --name keys.acme.example --out directory
npx tessellog keygen --name alice --out alice
npx tessellog keygen --name alice --out mallory
```

`alice.pub` is the public key the directory will publish for Alice. Mallory's key looks just like it, with the same name, but it belongs to someone else.

## 2. Run the directory's log

In a second terminal, in the same folder, start the log and leave it running:

```sh
npx tessellog serve --storage-dir directory-log --private-key directory.key
```

Anyone can add to this log, which is fine on your own computer. A real directory would only accept keys from users who have proved who they are ([Who may add records](./personalities.md#who-may-add-records)).

## 3. Publish a key

Each entry in the log says "this user's key is this", as a short piece of JSON. Save this as `publish.ts`:

<!-- snippet: key-directory/publish.ts -->
```ts
import { readFile, writeFile } from "node:fs/promises";

const [user = "", keyFile = ""] = process.argv.slice(2);
const key = (await readFile(keyFile, "utf8")).trim();
const entry = JSON.stringify({ key, published: new Date().toISOString(), user });

const response = await fetch("http://127.0.0.1:2024/add", { method: "POST", body: entry });
if (!response.ok) throw new Error(`the directory refused the entry: ${response.status}`);
const index = (await response.text()).trim();

await writeFile(`${user}-${index}.json`, entry);
console.log(`published ${user}'s key at index ${index}, saved as ${user}-${index}.json`);
```

Publish Alice's key:

```sh
npx tsx publish.ts alice alice.pub
```

```text
published alice's key at index 0, saved as alice-0.json
```

The directory hands out `alice-0.json` and its position in the log (its *index*), `0`, to anyone who asks for Alice's key, for example on her profile page.

## 4. Check a key before trusting it

Someone who wants Alice's key gets `alice-0.json` and the position `0` from the directory. Before using the key, they check that the directory really published it, in a log that anyone can watch:

```sh
npx tessellog verify --url http://127.0.0.1:2024/ --log-key directory.pub --index 0 alice-0.json
```

```text
verified: alice-0.json is entry 0 of keys.acme.example (checkpoint size 1)
```

Only then do they read the key out of the file and use it. A key that isn't in the log fails this check, so the directory can't quietly hand out a key that Alice could never see.

## 5. Alice watches the log

Checking keys only helps if someone watches what the directory publishes, and the person who cares most about Alice's key is Alice. Save this as `watch.ts`. It reads every new entry, proving each one, and raises an alert for any key under Alice's name that isn't one of hers:

<!-- snippet: key-directory/watch.ts -->
```ts
import { readFile } from "node:fs/promises";
import { createHttpFetcher, createLogClient, createMonitor } from "@tessellog/client";
import { createFileCheckpointStore } from "@tessellog/client/node";
import { verifierFromKey } from "@tessellog/core";

type Binding = { readonly user: string; readonly key: string };

const bindingIn = (entry: Uint8Array): Binding | undefined => {
  const value: unknown = JSON.parse(new TextDecoder().decode(entry));
  if (typeof value !== "object" || value === null || !("user" in value) || !("key" in value)) {
    return undefined;
  }
  const { user, key } = value;
  return typeof user === "string" && typeof key === "string" ? { user, key } : undefined;
};

const [user = "", ...myKeyFiles] = process.argv.slice(2);
const myKeys = new Set(await Promise.all(myKeyFiles.map(async (file) => (await readFile(file, "utf8")).trim())));

let alerts: readonly string[] = [];
const monitor = createMonitor({
  client: createLogClient({
    fetcher: createHttpFetcher({ baseUrl: "http://127.0.0.1:2024/" }),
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

`createMonitor` does the hard part ([Monitoring](./verifying.md#monitoring)). It checks that the log has only grown since last time, proves every new entry, and remembers where it got to in `alice.state`. If the directory ever rewrote its history, to remove an entry or change one, the watcher would stop with `ALARM: …`.

## 6. Catch an impostor

Now Mallory, perhaps with access to the directory's systems, publishes a key under Alice's name:

```sh
npx tsx publish.ts alice mallory.pub
```

Anyone who checks this key, as in step 4, will find it really is in the log, so it passes. That is exactly why Alice watches. The next time her watcher runs:

```sh
npx tsx watch.ts alice alice.pub
```

```text
ALERT: entry 1 publishes a key for alice that isn't yours: alice+0a4544b2+AewJ…
checked 1 new entries, up to size 2
```

It exits with status 1, so it can send Alice a message or alert whoever is on call. The entry stays in the log for good, so Mallory's key can't be quietly removed to cover the tracks.

Each alert is raised once: the watcher moves on after reporting an entry, so the next run checks only newer entries. Act on an alert when it appears, for example by reporting the bad key and asking the directory to publish a revocation.

Run the watcher regularly, from a scheduler such as cron (the standard Unix scheduler). Each user, or an app on their behalf, can run their own. When Alice gets a new key, she adds its file to the command (`npx tsx watch.ts alice alice.pub alice-new.pub`).

## What a log can and can't promise here

A transparency log makes every key the directory has ever published visible, permanently, to everyone. That turns a silent attack into one that the victim can see.

It can't, on its own, prove that the key you were given is Alice's **latest** key. A directory could hand you an older key of hers that she has since replaced. Directories handle this by publishing replacements and revocations (entries saying a key must no longer be used) as further entries, and by watching for their users. Proving the latest value for a name directly needs a different structure, a *verifiable map* (a lookup table whose answers come with proofs), which tessellog doesn't provide ([Is it right for you?](./concepts.md#is-it-right-for-you)).

## Going further

- **Witnesses.** Without witnesses, the directory could show Alice one log and everyone else another, with Mallory's key only in theirs. Independent witnesses countersign the log so everyone sees the same one. Start the log with `--witness-policy`, and have clients and watchers require the policy ([Witnessing](./witnessing.md)).
- **Offline checks.** The directory can hand out an offline proof with each key, so people can check it without reaching the log ([Offline proofs](./verifying.md#offline-proofs-experimental), experimental).
- **Personal data.** Everything in the log is public and permanent, and user names are often personal data. Publish names that users have chosen to make public, such as a username, rather than private details like an email address. A plain hash of an email address doesn't hide it: anyone can hash a guess and compare ([Logging sensitive data](./sensitive-data.md)).
