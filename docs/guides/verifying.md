# Verifying and monitoring logs

`@tessellog/client` checks a log without trusting the server that serves it. It reads a log over HTTP, from a folder on disk, or from any other source. It works with any log in the standard file format ([C2SP tlog-tiles](https://c2sp.org/tlog-tiles)), including logs that tessellog didn't write. It also runs in web browsers.

## A client

<!-- snippet: client/verify-over-http.ts -->
```ts
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import { createFileCheckpointStore } from "@tessellog/client/node";
import { verifierFromKey } from "@tessellog/core";

const client = createLogClient({
  fetcher: createHttpFetcher({ baseUrl: "https://log.example.com/" }),
  logVerifier: verifierFromKey("example.com/my-log+afda4ace+AcOem5yfbPSq9fNpNGwfDJ+fU8XvGDaJweXRm65tp4RB"),
  trustStore: createFileCheckpointStore({ path: "trusted-checkpoint" }),
});

export const checkEntry = (entry: Uint8Array, index: bigint) => client.verifyEntry({ entry, index });
```

`verifyEntry` makes every check in one call. It reads the latest checkpoint and checks the log's signature. If you give a `witnessPolicy`, it checks the witnesses' signatures too. Then it proves that `entry` is at `index`, and returns the checkpoint it checked against.

The client takes the log's name, its *origin*, from the verifier key, so pass `origin` only if the two differ.

### Remembering what you trusted

A single check proves that an entry is in the log *as the server shows it today*. It can't tell you whether the log has rewritten its history since you last looked. To catch that, a client has to remember the last checkpoint it trusted and check that each new one extends it.

`trustStore` does this for you. Each time the client reads a checkpoint, it:
1. loads the checkpoint it trusted last time;
2. proves that the new one is consistent with it, and refuses the new one if not: `log is inconsistent with the trusted checkpoint of size …`;
3. saves the new one as trusted, with its signatures.

The store keeps the checkpoint exactly as the log signed it. So if the log later rewrites its history, you hold two checkpoints signed by the log that can't both be true, and you can show them to anyone.

A cache can serve a checkpoint that is *older* than the trusted one for a few seconds. The client accepts it if it is consistent, but it doesn't move the trust backwards.

The client can't tell how old a checkpoint is. A checkpoint holds no time, so a log or a cache could keep serving the same valid checkpoint long after the log has moved on, and every check would pass. Witness cosignatures record when each witness signed, but the client doesn't check how long ago that was. If it matters that you see recent entries, alert when a log you expect to grow hasn't grown for longer than you'd expect, and compare checkpoints with other people who watch the log.

| Store | Keeps the trusted checkpoint |
|---|---|
| `createFileCheckpointStore({ path })` from `@tessellog/client/node` | in a file, so it survives restarts |
| `createMemoryCheckpointStore()` | in memory, for a long-running service or a web page |
| your own `{ load, save }`, which store the signed checkpoint as text | anywhere else, such as a database or the browser's `localStorage` |

`save(signedCheckpoint, replaces)` must write only if the store still holds `replaces` (or nothing, when `replaces` is `undefined`), and return whether it did. That's what stops two checks running at once from moving the trust backwards: the slower one finds the store has changed, checks again against what is there now, and doesn't save an older checkpoint over a newer one. The file store takes a lock file, `<path>.lock`, so two processes can share it. A lock more than 30 seconds old was left by a crash, and one process takes it over; another process starting at the same moment waits. If a crash leaves `<path>.lock.takeover` behind as well, remove both files. The store keeps the signed checkpoint exactly as the log served it, signature lines in their order, so it can stand as evidence.

Don't let users delete the store to make an error go away. The store is there to catch an inconsistency ([Mistakes to avoid](#mistakes-to-avoid-in-a-client)).

Methods don't throw. Each one returns a **result**, which is either `{ ok: true, value }` or `{ ok: false, error }` with the reason. There are two kinds of failure, and they mean different things:

- **The log served something that doesn't check out**, such as a bad signature, a proof that doesn't match, or a history that changed. This is evidence that the log, or someone between you and it, misbehaved. Keep it.
- **The client couldn't reach the log**, because of a server error or a network failure. The message says what couldn't be read, such as `cannot read the checkpoint: fetch failed` or `GET …/tile/0/000 failed with status 503`. This tells you nothing about the log's honesty. Try again later.

| Method | Checks |
|---|---|
| `verifyEntry({ entry, index })` | Everything `latestCheckpoint` checks, then that `entry` is at `index`. Returns the checkpoint. |
| `latestCheckpoint()` | The checkpoint is well-formed and has the expected origin. The log key signed it. With `witnessPolicy`, the policy's quorum cosigned it. With `trustStore`, it is consistent with the trusted checkpoint. |
| `proveInclusion({ entry, index, checkpoint })` | The entry's leaf hash is at `index` in the tree that `checkpoint` commits to. |
| `checkConsistency(older, newer)` | `newer` extends `older` without changing it, and is not smaller. |
| `entries({ checkpoint, from?, to? })` | Streams entries and proves each one against the checkpoint. It checks whole bundles. Every entry in a bundle that overlaps the range must hash to the checkpoint root, so it also catches tampering just outside the range. It refuses a bundle with too many or too few entries. |
| `checkLog()` | Everything `latestCheckpoint` checks, then the whole log: it reads every entry bundle, rebuilds the tree from the entries, and requires every tile the log serves to match the rebuilt one byte for byte and the rebuilt root to be the checkpoint's. Returns the checkpoint, or the first file that doesn't match. It reads the whole log once, keeping only the right-hand edge of the tree in memory. |

### Mistakes to avoid in a client

A check only helps if a failure stops something. Projects that added checks to installers and package managers learned a few lessons, which [transparency.dev](https://transparency.dev/application/add-tamper-checking-to-a-package-manager/) describes.
- Fail closed. When a check proves something wrong, stop. A warning that users can click past protects nobody.
- Never let users reset what the client trusts. The saved checkpoint is how the client detects a log that rewrites history. If deleting it makes a failure go away, users will delete it.
- Tell the two kinds of failure apart. If the client can't reach the log, retry later. If the log served something false, treat it as a security incident. Report it to whoever can act on it, as well as to the person who saw it.

## Fetchers

A fetcher has three methods: `readCheckpoint`, `readTile(address)` and `readEntryBundle(address)`. Each returns bytes, or `undefined` when the file is missing.

- `createHttpFetcher({ baseUrl, fetch?, layout? })` fetches over HTTP. Pass your own `fetch` to add headers, retries or caching.
- `createFileFetcher({ root, layout? })` from `@tessellog/client/node` reads a log directory.
- An appender's `reader` and `createLogReader({ driver })` work as fetchers directly, which is handy in tests.

Once a full tile exists, its partial tile may be garbage-collected. Both fetchers then fall back to the full tile, so clients holding older checkpoints keep working.

## Streaming entries

<!-- snippet: client/stream-entries.ts -->
```ts
import type { LogClient } from "@tessellog/client";

export const printEntries = async (client: LogClient, from: bigint) => {
  const latest = await client.latestCheckpoint();
  if (!latest.ok) throw new Error(latest.error);

  for await (const streamed of client.entries({ checkpoint: latest.value.checkpoint, from })) {
    if (!streamed.ok) throw new Error(streamed.error);
    console.log(streamed.value.index, new TextDecoder().decode(streamed.value.entry));
  }
};
```

Each streamed entry has been proved to be in the checkpoint's tree. The client doesn't just compare bundles with level-0 tiles, because that would trust the server's tiles. It caches tile reads for the length of a stream.

## Monitoring

A **monitor** watches a log over time:
- It remembers the last checkpoint it trusted.
- It checks every new checkpoint is consistent with it.
- It proves every new entry.

Monitors are how people notice a log misbehaving, whether that's a fork, a rollback or an entry that shouldn't be there. `createMonitor` in `@tessellog/client` builds one. Give it a client and a function to call with each new entry. You can also give it a `trustStore`, so it carries on where it left off after a restart. Give the monitor its own store, not the one its client uses. A client saves each checkpoint as soon as `latestCheckpoint` accepts it, so a shared store would already hold the new checkpoint when the monitor looked, and the monitor would never report an entry. Each `poll()` checks the latest checkpoint and reports the new entries. The monitor moves its trust forward only once every new entry has been proven and handled. If the log serves a checkpoint older than one the monitor already trusts, but with the same history, the poll succeeds with `stale: true` and the `served` checkpoint, so you can notice a log or mirror that has stopped growing or gone back.

The `tessellog monitor` command runs a monitor from the command line ([The tessellog command](./cli.md)). It prints each new entry's hash and exits with status 1 on an alarm, so you can drive alerting from it:

```sh
npx tessellog monitor --url https://log.example.com/ --log-key my-log.pub --state monitor.state
```

To catch a log that shows different histories to different people, compare checkpoints with other monitors, or require witness cosignatures. See [Witnessing](./witnessing.md).

A monitor must read every entry, rather than searching for the ones it cares about. A log can prove that an entry is in it, but it can't prove that a search found every matching entry. A log, or a search service in front of it, could leave the dangerous one out.

A monitor catches:
- a checkpoint that doesn't extend the last one it trusted, such as a rewritten history or a rollback;
- an entry that doesn't match the checkpoint;
- an entry that shouldn't be there, if `onEntry` knows what to look for.

On its own, it doesn't catch:
- a log showing different histories to different people, because each monitor sees only its own;
- a log that stops growing, or serves an old checkpoint, because a checkpoint holds no time;
- a problem between polls, until the next one.

Proofs show that the log is honest about *what it holds*. They can't tell you whether an entry should be there. Only someone who understands the entries can spot a release you didn't make or a certificate you didn't ask for. That is the monitor's job. It only helps if it runs often enough for you to act before harm is done.

## Offline proofs (experimental)

A client needs the log to prove anything, but an auditor often has only a file. A **tlog proof** ([C2SP tlog-proof](https://c2sp.org/tlog-proof)) is a file that carries the proof with it. It holds an entry's index, its inclusion proof, and the checkpoint exactly as the log published it, with the witnesses' cosignatures. Anyone with the log's key and a witness policy can check it offline.

> **Experimental.** The tlog-proof spec is still a draft, so this API and the format may change in a minor release until the spec is tagged. See [ADR 13](../adr/0013-offline-proofs-with-tlog-proof.md).

`createTlogProofMaker` from `@tessellog/client/experimental` takes the same options as `createLogClient`. It makes a proof for an index in the log's latest checkpoint, and refuses if that checkpoint doesn't verify, doesn't meet the witness policy, or rewrites history the trust store remembers:

<!-- snippet: client/make-tlog-proof.ts -->
```ts
import type { LogClientOptions } from "@tessellog/client";
import { createTlogProofMaker } from "@tessellog/client/experimental";

export const proofFor = async (options: LogClientOptions, index: bigint): Promise<Uint8Array> => {
  const proof = await createTlogProofMaker(options).make({ index });
  if (!proof.ok) throw new Error(proof.error);
  return proof.value;
};
```

To prove several entries, `makeAll({ indices })` makes every proof against the same checkpoint, so they can be checked together.

The proof doesn't contain the entry. Whoever checks it brings the entry, or its leaf hash, separately:

<!-- snippet: client/verify-tlog-proof.ts -->
```ts
import { leafHash, type NoteVerifier, type Policy } from "@tessellog/core";
import { verifyTlogProof } from "@tessellog/core/experimental";

export const checkProof = async (
  proof: Uint8Array,
  entry: Uint8Array,
  logVerifier: NoteVerifier,
  witnessPolicy: Policy,
): Promise<void> => {
  const verdict = await verifyTlogProof({
    proof,
    leafHash: leafHash(entry),
    origin: logVerifier.name,
    logVerifier,
    witnessPolicy,
  });
  if (verdict.kind !== "verified") throw new Error(`${verdict.kind}: ${verdict.error}`);
  console.log(`entry ${verdict.index} is in the log, and its witnesses agree`);
};
```

`verifyTlogProof` returns one of three verdicts:
- `verified` means the log signed the checkpoint, the entry is in it, and the witness policy is met.
- `failed` means something is proven wrong, such as a bad signature, the wrong origin, or an inclusion proof that doesn't lead to the checkpoint's root.
- `incomplete` means nothing is wrong, but the cosignatures don't meet the witness policy.

The `tessellog proof` command makes and verifies proofs. `proof verify` exits with 0, 1 or 2 for those verdicts, and with 3 if it couldn't run:

```sh
npx tessellog proof make --url https://log.example.com/ --log-key my-log.pub --index 42 --out release.tlog-proof
npx tessellog proof verify release.tlog-proof --log-key my-log.pub --policy witnesses.policy --entry release.tar.gz
```

A proof shows that the entry is in one checkpoint. To show that the checkpoint belongs to the same history everyone else sees, require witnesses in the policy.

To check a proof without installing anything, use the [Verify a proof](../verify.md) page. It runs the same checks in your browser and uploads nothing.

## Reading other layouts

Pass `layout` to the client and fetcher to read a log whose entry bundles use another format. For example, `staticCtLayout` from `@tessellog/static-ct` reads static-CT logs. See [Static CT](./static-ct.md).
