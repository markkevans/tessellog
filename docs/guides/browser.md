# Tutorial: checking records in the browser

A transparency log only protects the people who check it. Often the person who most needs to check is a visitor to a web page. They might be downloading a release, reading a published document or looking up a key. In this tutorial you'll build a web page that checks a record itself, in the visitor's browser. The visitor doesn't have to take your server's word for it.

When you finish, you'll have a page that:
- downloads only the few small files it needs from the log;
- checks the log's signature and proves the record is in it;
- remembers the last state of the log it trusted, and refuses a log that later rewrites that history.

It takes about fifteen minutes. If transparency logs are new to you, read [Understanding transparency logs](./transparency-logs.md) first.

## Why check in the browser?

If your server checks a record and tells the page "verified", the visitor still has to trust your server. If the page checks the record itself, the visitor's browser runs the code and reads only the log's public files. If your server lies, the page catches it. `@tessellog/client` runs in any modern browser for this reason.

## Set up a project

You need Node.js 24 or later, and a web browser.

```sh
mkdir browser-check && cd browser-check
npm init -y
npm pkg set type=module
npm install @tessellog/core @tessellog/client
npm install --save-dev esbuild @tessellog/cli
mkdir public
```

[esbuild](https://esbuild.github.io) bundles the page's code. Bundling combines your code and the libraries it uses into one file a browser can load. esbuild also serves the page while you try it.

## 1. A log to check

Make a key and a log with one record in it, then serve the log:

```sh
npx tessellog keygen --name example.com/browser-log --out log
printf 'hello from the log' > hello.txt
npx tessellog append --storage-dir my-log --private-key log.key hello.txt
npx tessellog serve --storage-dir my-log --private-key log.key
```

Leave the log running on port 2024. Open a second terminal in the same folder for the rest.

The page will be on a different address, port 8080. A browser only lets a page read files from another address if that server allows it, using a rule called **CORS** (cross-origin resource sharing). `tessellog serve` and [`@tessellog/http`](./personalities.md) let any page read a log's public files, but not add to the log. If you serve a log from S3, R2 or a content delivery network (CDN), do the same in its CORS settings. Allow reads (`GET` requests) from any website.

## 2. The page

Save this as `public/index.html`:

<!-- snippet: browser/index.html -->
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Check a record</title>
    <script type="module" src="check.js"></script>
  </head>
  <body>
    <h1>Check a record</h1>
    <form>
      <p><label>Log address <input name="logUrl" value="http://127.0.0.1:2024/" size="40"></label></p>
      <p><label>Log's verifier key <input name="logKey" size="80"></label></p>
      <p><label>Position (index) <input name="index" value="0" size="6"></label></p>
      <p><label>The record <textarea name="entry" rows="3" cols="60"></textarea></label></p>
      <p><button>Check</button></p>
    </form>
    <p><output></output></p>
  </body>
</html>
```

A real page wouldn't ask the visitor for the log's key. You'd build the key in, and fill in the record from what the visitor is looking at. The form makes it easy to experiment.

## 3. The code that checks

Save this as `check.ts`:

<!-- snippet: browser/check.ts -->
```ts
import { createHttpFetcher, createLogClient, type CheckpointStore } from "@tessellog/client";
import { verifierFromKey } from "@tessellog/core";

const browserTrustStore = (name: string): CheckpointStore => ({
  load: async () => localStorage.getItem(name) ?? undefined,
  save: async (signedCheckpoint, replaces) => {
    if ((localStorage.getItem(name) ?? undefined) !== replaces) return false;
    localStorage.setItem(name, signedCheckpoint);
    return true;
  },
});

export type Check = {
  readonly logUrl: string;
  readonly logKey: string;
  readonly index: string;
  readonly entry: string;
};

export const checkRecord = async ({ logUrl, logKey, index, entry }: Check): Promise<string> => {
  const logVerifier = verifierFromKey(logKey);
  const client = createLogClient({
    fetcher: createHttpFetcher({ baseUrl: logUrl }),
    logVerifier,
    trustStore: browserTrustStore(`tessellog:${logVerifier.name}`),
  });
  const verified = await client.verifyEntry({ entry: new TextEncoder().encode(entry), index: BigInt(index) });
  return verified.ok
    ? `verified: entry ${index} is in ${verified.value.origin} (checkpoint size ${verified.value.size})`
    : `not verified: ${verified.error}`;
};

const form = document.querySelector("form");
const result = document.querySelector("output");
form?.addEventListener("submit", (event) => {
  event.preventDefault();
  const field = (name: string): string => {
    const value = new FormData(form).get(name);
    return typeof value === "string" ? value : "";
  };
  const check = { logUrl: field("logUrl"), logKey: field("logKey"), index: field("index"), entry: field("entry") };
  checkRecord(check).then(
    (message) => result?.replaceChildren(message),
    (error: unknown) => result?.replaceChildren(`could not check: ${error instanceof Error ? error.message : String(error)}`),
  );
});
```

`verifyEntry` makes every check in one call. It downloads the log's latest signed summary, which is called its [checkpoint](./glossary.md). It checks the log's signature on that checkpoint. Then it proves the record is at the position you gave. [Verifying and monitoring](./verifying.md) covers this in more depth.

`browserTrustStore` keeps the last checkpoint the page trusted in the browser's `localStorage`. Each later check proves that the log has only grown since then. If the log has rewritten its history, the page refuses it, even if every file it serves looks valid. See [Remembering what you trusted](./verifying.md#remembering-what-you-trusted). Any object with `load` and `save` works as a trust store. `save` must only replace the checkpoint it was told it replaces, which `localStorage` can check and set in one step.

In the second terminal, in the `browser-check` folder, bundle it and serve the page:

```sh
npx esbuild check.ts --bundle --format=esm --outfile=public/check.js
npx esbuild --servedir=public --serve=127.0.0.1:8080
```

## 4. Check a record

Open http://127.0.0.1:8080 in your browser. Paste the log's key into the second box. The key is the contents of `log.pub`. Type `hello from the log` as the record, then click **Check**:

```text
verified: entry 0 is in example.com/browser-log (checkpoint size 1)
```

Change one letter of the record and check again:

```text
not verified: the entry is not the one at index 0: calculated root does not match expected root
```

From your text and the proof, the page worked out the log's root hash, and it didn't match the one the log signed.

The page downloaded the log's files and did all the work itself. Your server only handed out files. It had no way to change the answer.

## 5. What the browser remembered

Open your browser's developer tools and look at the page's local storage. In Chrome, right-click the page and choose **Inspect**, then **Application**, then **Local storage**. Under `tessellog:example.com/browser-log` you'll find the checkpoint the page last trusted, as the log signed it. It holds the log's name, its size, its root hash and the log's signature. Next time, even after a restart, the page checks that the log is consistent with this checkpoint before it trusts anything new.

That catches a log that rewrites history after the visitor's first check. It won't catch a log that showed this visitor a different history from the start. For that, you need independent [witnesses](./witnesses-and-split-views.md). Witnesses are services that countersign the log so everyone sees the same history. Pass `witnessPolicy` to `createLogClient`, and the page will only trust checkpoints the policy's witnesses have countersigned. [Witnessing](./witnessing.md) explains how to set this up.

## Going further

- Hand the visitor a single proof file with the record, instead of having the page fetch from the log. The page checks it with `verifyTlogProof` from `@tessellog/core/experimental`, with no network at all. See [Offline proofs](./verifying.md#offline-proofs-experimental). This feature is experimental.
- Check evidence from an audit trail. `auditEvidence` from `@tessellog/audit-trail/experimental` also runs in the browser, so an auditor can check an evidence file in a web page. See [An audit trail for an AI agent](./agent-audit.md).
- Serve the log from storage. Put the log's public files in S3 or R2 behind a CDN, and allow reads from any website in its CORS settings. The page works the same. See [Serving reads at scale](./personalities.md#serving-reads-at-scale).
