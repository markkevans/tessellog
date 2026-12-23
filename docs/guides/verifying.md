# Verifying and monitoring logs

A log is only as trustworthy as the checks people make against it. `@tessellog/client` checks a log without trusting the server it comes from. It reads logs over HTTP, from a folder on disk, or from any other source, and works with any log in the standard file format ([C2SP tlog-tiles](https://c2sp.org/tlog-tiles)), not only tessellog's. It also runs in web browsers.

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

`verifyEntry` makes every check in one call. It reads the latest checkpoint, checks the log's signature (and the witnesses', if you give a `witnessPolicy`), and proves that `entry` is at `index`. It returns the checkpoint it checked against. The client takes the log's name, its *origin*, from the verifier key. Pass `origin` only if the two differ.

### Remembering what you trusted

A single check proves that an entry is in the log *as the server shows it today*. It can't tell whether the log has quietly rewritten its history since you last looked. To catch that, a client has to remember the last checkpoint it trusted, and check that each new one extends it.

`trustStore` does this for you. With a store, every time the client reads a checkpoint, it:
1. loads the checkpoint it trusted last time;
2. proves that the new one is consistent with it, and refuses the new one if not: `log is inconsistent with the trusted checkpoint of size …`;
3. saves the new one as trusted.

A checkpoint *older* than the trusted one, as a cache can serve for a few seconds, is accepted if it is consistent, but it doesn't move the trust backwards.

| Store | Keeps the trusted checkpoint |
|---|---|
| `createFileCheckpointStore({ path })` from `@tessellog/client/node` | in a file, so it survives restarts |
| `createMemoryCheckpointStore()` | in memory, for a long-running service or a web page |
| your own `{ load, save }` | anywhere else, such as a database or the browser's `localStorage` |

Don't let users delete the store to make an error go away. An inconsistency is exactly what it exists to catch ([Mistakes to avoid](#mistakes-to-avoid-in-a-client)).

Every method returns a **result** rather than throwing: `{ ok: true, value }`, or `{ ok: false, error }` with the reason. There are two kinds of failure, and they mean different things:
- **The log served something that doesn't check out**, such as a bad signature, a proof that doesn't match, or a history that changed. This is evidence that the log, or someone between you and it, misbehaved. Keep it.
- **The client couldn't reach the log**, for example a server error or a network failure. The message says what couldn't be read, such as `cannot read the checkpoint: fetch failed` or `GET …/tile/0/000 failed with status 503`. This says nothing about the log's honesty: try again later.

| Method | Checks |
|---|---|
| `verifyEntry({ entry, index })` | Everything `latestCheckpoint` checks, then that `entry` is at `index`. Returns the checkpoint. |
| `latestCheckpoint()` | The checkpoint is well-formed and has the expected origin. The log key signed it. With `witnessPolicy`, the policy's quorum cosigned it. With `trustStore`, it is consistent with the trusted checkpoint. |
| `proveInclusion({ entry, index, checkpoint })` | The entry's leaf hash is at `index` in the tree that `checkpoint` commits to. |
| `checkConsistency(older, newer)` | `newer` extends `older` without changing it, and is not smaller. |
| `entries({ checkpoint, from?, to? })` | Streams entries, proving **each one** against the checkpoint. It checks whole bundles: every entry in a bundle that overlaps the range must hash to the checkpoint root, so tampering just outside the range is caught too. A bundle with too many or too few entries is refused. |

### Mistakes to avoid in a client

Checking is only useful if a failed check stops something. Projects adding checks to installers and package managers have learned a few lessons ([transparency.dev](https://transparency.dev/application/add-tamper-checking-to-a-package-manager/) describes them):
- **Fail closed.** When a check proves something wrong, refuse to go on. A warning that users can click past protects nobody.
- **Never let users reset what the client trusts.** A client that remembers the last checkpoint it trusted detects a log that rewrites history. If a failure can be "fixed" by deleting that saved checkpoint, users will do it, and the protection is gone.
- **Tell the two kinds of failure apart.** "Can't reach the log" is a reason to retry later. "The log is lying" is a security incident: report it to whoever can act on it, not only to the person who saw it.

## Fetchers

A fetcher has three methods: `readCheckpoint`, `readTile(address)` and `readEntryBundle(address)`. Each returns bytes, or `undefined` when the file is missing.

- `createHttpFetcher({ baseUrl, fetch?, layout? })` fetches over HTTP. Pass your own `fetch` to add headers, retries or caching.
- `createFileFetcher({ root, layout? })` from `@tessellog/client/node` reads a log directory.
- An appender's `reader`, and `createLogReader({ driver })`, can be used as a fetcher directly. This is useful in tests.

When a partial tile has been garbage-collected because its full tile now exists, both fetchers fall back to the full tile. Clients holding older checkpoints keep working.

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

Each streamed entry has been proved to be in the checkpoint's tree. Comparing bundles against level-0 tiles alone would trust the server's tiles. Tile reads are cached for the duration of a stream.

## Monitoring

A **monitor** watches a log over time:
- It remembers the last checkpoint it trusted.
- It checks every new checkpoint is consistent with it.
- It proves every new entry.

This is how a log's misbehaviour gets noticed, whether a fork, a rollback or an entry that shouldn't be there. `createMonitor` in `@tessellog/client` does it: give it a client, a function to call with each new entry, and optionally a `trustStore` so it carries on where it left off after a restart. Each `poll()` checks the latest checkpoint and reports the new entries, and it only moves its trust forward once every new entry has been proven and handled.

The `tessellog monitor` command runs one from the command line. It prints each new entry's hash, and exits with status 1 on an alarm, so it can drive alerting ([The tessellog command](./cli.md)):

```sh
npx tessellog monitor --url https://log.example.com/ --log-key my-log.pub --state monitor.state
```

To catch a log that shows different histories to different people, compare checkpoints with other monitors, or require witness cosignatures. See [Witnessing](./witnessing.md).

A monitor must read **every** entry, not search for the ones it cares about. A log can prove that an entry is in it, but it can't prove that a search found every matching entry. A log, or a search service in front of it, could leave the dangerous one out.

Proofs show that the log is honest about *what it holds*. Only someone who understands the entries can tell whether one of them should be there: a release you didn't make, a certificate you didn't ask for. That is the monitor's job, and it only helps if it runs often enough to act before harm is done.

## Offline proofs (experimental)

A client needs the log to prove anything. An auditor often has only a file. A **tlog proof** ([C2SP tlog-proof](https://c2sp.org/tlog-proof)) is that file. It holds an entry's index, its inclusion proof and the checkpoint exactly as the log published it, with the witnesses' cosignatures. Anyone with the log's key and a witness policy can check it offline.

> **Experimental.** The tlog-proof spec is still a draft, so this API and the format may change in a minor release until the spec is tagged. See [ADR 13](../adr/0013-offline-proofs-with-tlog-proof.md).

A client makes a proof for an index in its latest checkpoint. It refuses if that checkpoint doesn't verify or doesn't meet the client's witness policy:

<!-- snippet: client/make-tlog-proof.ts -->
```ts
import type { LogClient } from "@tessellog/client";

export const proofFor = async (client: LogClient, index: bigint): Promise<Uint8Array> => {
  const proof = await client.tlogProof({ index });
  if (!proof.ok) throw new Error(proof.error);
  return proof.value;
};
```

The proof does not contain the entry. Whoever checks it brings the entry, or its leaf hash, separately:

<!-- snippet: client/verify-tlog-proof.ts -->
```ts
import { leafHash, verifyTlogProof, type NoteVerifier, type Policy } from "@tessellog/core";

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
- **`verified`:** the log signed the checkpoint, the entry is in it, and the witness policy is met.
- **`failed`:** something is proven wrong, such as a bad signature, the wrong origin, or an inclusion proof that does not lead to the checkpoint's root.
- **`incomplete`:** nothing is wrong, but the cosignatures do not meet the witness policy.

The `tessellog proof` command makes and verifies proofs. `proof verify` exits with 0, 1 or 2 for those verdicts, and 3 if it could not run:

```sh
npx tessellog proof make --url https://log.example.com/ --log-key my-log.pub --index 42 --out release.tlog-proof
npx tessellog proof verify release.tlog-proof --log-key my-log.pub --policy witnesses.policy --entry release.tar.gz
```

A proof shows the entry is in one checkpoint. To show that checkpoint is part of the history everyone else sees, require witnesses in the policy.

## Reading other layouts

Pass `layout` to the client and fetcher to read a log whose entry bundles use another format. For example, `staticCtLayout` from `@tessellog/static-ct` reads static-CT logs. See [Static CT](./static-ct.md).
