# Witnessing

A signed checkpoint proves that the log said something. It doesn't prove that the log said the same thing to everyone. A log could show one history to some clients and another to the rest. That's a [split view](./witnesses-and-split-views.md), and a log's signature alone can't stop it.

A **witness** remembers the latest checkpoint it has seen for each log. It cosigns a new checkpoint only if it can verify that the new one extends the old one.

Your client can require cosignatures from enough independent witnesses. The set of witnesses it requires is the **quorum**. Unless all of those witnesses conspire together, a client that sees a quorum knows everyone is seeing the same log.

tessellog implements three C2SP specifications:
- [tlog-witness](https://c2sp.org/tlog-witness), which says how a log sends a witness a checkpoint to countersign;
- [tlog-cosignature](https://c2sp.org/tlog-cosignature), for ML-DSA-44 and Ed25519 `cosignature/v1` cosignatures;
- [tlog-policy](https://c2sp.org/tlog-policy), for the quorum rules.

## Finding witnesses

Witnesses protect your users only if people other than you run them, so you need to find some.

The public witness network is one place to look. Independent organisations run witnesses for public logs. The ones listed at [witness-network.org](https://witness-network.org) follow the same C2SP witness standard that tessellog uses. Its [participation page](https://witness-network.org/participate) explains how to ask for a log to be witnessed. Check its current instructions before you apply.

You can also ask people you already work with. Partners, customers or other projects can each run a witness for each other's logs. tessellog includes a complete witness ([Running a witness](#running-a-witness)), and [`tessellog witness`](./cli.md#running-a-witness) runs one from the command line.

You can also start with your own witnesses. A witness you run on separate infrastructure catches some failures, such as a compromised log server. It can't protect anyone against you, so add independent ones when you can.

A log with no witnesses still proves to everyone who checks it that records are in it and that its history only grew. It can't prove that everyone is being shown the same log ([part 4](./witnesses-and-split-views.md)).

## Policies

A policy names the witnesses and how many must agree:

```
witness W1 example.com/witness+b23d4f67+BEVLyBUt… https://witness.example.com/
witness W2 example.org/witness+c3acd4d0+BEgafMlE… https://witness.example.org/
group either any W1 W2
quorum either
```

Each line does one thing:
- `witness NAME KEY [URL]` defines a witness. The key is its cosignature verifier key, either ML-DSA-44 (type `0x06`) or Ed25519 (type `0x04`). See [witness keys](./keys-and-signing.md#witness-keys). The URL is where checkpoints are submitted.
- `group NAME any|all|N MEMBERS…` defines a group. A group can contain witnesses or other groups.
- `quorum NAME` names the witness or group that must be satisfied.

`parsePolicy(text)` checks the policy against the spec's rules. For example, names must be defined before they're used, and a group can't list a member twice. It returns a `Result`.

## A log that publishes only witnessed checkpoints

<!-- snippet: witnessing/policy.ts -->
```ts
import { createAppender, createMemoryDriver } from "@tessellog/appender";
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import { parsePolicy, type NoteSigner, type NoteVerifier } from "@tessellog/core";

const policyText = `
witness W1 example.com/witness+b23d4f67+BEVLyBUt2RhO0bBma3n+Ox0colWVon+MUax/RUnjJ/aa https://witness.example.com/
witness W2 example.org/witness+c3acd4d0+BEgafMlEzlQ0GMmcJUn07hgy9nlILMIEgU3hWixaJy6s https://witness.example.org/
group either any W1 W2
quorum either
`;

const policy = parsePolicy(policyText);
if (!policy.ok) throw new Error(policy.error);

export const witnessedAppender = (signer: NoteSigner) =>
  createAppender({
    driver: createMemoryDriver(),
    signer,
    witnessing: { policy: policy.value, timeout: 2_000 },
  });

export const witnessCheckingClient = (logVerifier: NoteVerifier) =>
  createLogClient({
    fetcher: createHttpFetcher({ baseUrl: "https://log.example.com/" }),
    origin: logVerifier.name,
    logVerifier,
    witnessPolicy: policy.value,
  });
```

At each checkpoint interval, the appender sends the new checkpoint to every witness the quorum refers to, all at once. Each request carries a consistency proof from the size that witness last saw. The appender doesn't contact witnesses the quorum never uses, or any witness under `quorum none`. It attaches the cosignatures that verify. It publishes the checkpoint only when the quorum is met. The log signs the checkpoint before it asks, so a checkpoint the witnesses refuse has still been signed, though it is never stored or served. A new log asks its witnesses to cosign its empty checkpoint before it adds its first entries, so it adds nothing until they answer.

- `timeout` (1,000ms by default) limits how long each round can take.
- If the quorum isn't met, nothing is published and the previous checkpoint stays current. With `failOpen: true`, the appender publishes anyway, with whatever cosignatures arrived. Use it only if staying available matters more to you than protection against split views.
- Every witness in the appender's policy needs a URL. Policies for clients may leave URLs out.

On the client side, `witnessPolicy` makes `latestCheckpoint()` fail unless the quorum's cosignatures verify.

### Asking a witness yourself

The appender talks to witnesses for you. To collect cosignatures some other way, for a log you don't run with the appender or for a personality that gathers them on demand, use `createWitnessClient({ url, verifier })` from `@tessellog/witness`, with the witness's cosignature verifier key. `addCheckpoint({ checkpoint, size, proof }, { signal })` sends a signed checkpoint with a consistency proof from the size the witness last saw, which `proof(oldSize)` builds (for a log on tiles, with `consistencyProofFromTiles` from `@tessellog/core`). The client starts by assuming the witness has seen nothing, remembers the size after each cosignature, and tries once more with the size the witness reports in a 409 reply. It returns the witness's cosignature lines only once they verify, ready to add to the end of the checkpoint, or an error saying why not.

## Running a witness

<!-- snippet: witnessing/witness.ts -->
```ts
import { parseCosignerKey, parseVerifierKey } from "@tessellog/core";
import { openPosixWitnessStore } from "@tessellog/driver-posix";
import { serveNode } from "@tessellog/http/node";
import { createWitness } from "@tessellog/witness";

const cosigner = parseCosignerKey(process.env["WITNESS_PRIVATE_KEY"] ?? "");
const log = parseVerifierKey("example.com/my-log+afda4ace+AcOem5yfbPSq9fNpNGwfDJ+fU8XvGDaJweXRm65tp4RB");
if (!cosigner.ok || !log.ok) throw new Error("bad witness configuration");

const witness = createWitness({
  cosigners: [cosigner.value],
  logs: [{ origin: log.value.name, verifiers: [log.value] }],
  store: await openPosixWitnessStore({ root: "./witness-state" }),
});

await serveNode({ handler: witness.handle, port: 2025, host: "0.0.0.0", onError: console.error });
```

`witness.handle` is a [fetch-style handler](./glossary.md) for `POST …/add-checkpoint`. It takes a web request and returns a response. It checks each request in the order the spec requires, and answers with these statuses when a check fails:
- `400`: the request is malformed.
- `404`: the log is unknown.
- `403`: the log's signature is bad.
- `409`: the old size doesn't match. The body carries the size the witness has.
- `422`: the consistency proof is bad.

The witness cosigns only after it has updated its store with a compare-and-swap. That update means "record this checkpoint, but only if the last one is still the one I checked against". Two checkpoints sent at the same moment can never both be accepted.

Choose the store with care. A witness that forgets what it has seen can be tricked into cosigning a rollback. `openPosixWitnessStore` keeps each log's latest checkpoint durably on disk. It also locks its directory so a second process can't use it. `createMemoryWitnessStore` is for tests only. You can write your own store by implementing `WitnessStore` (`latest` and `advance`). It should pass `describeWitnessStore` from `@tessellog/driver-conformance`.

To run a complete witness from the command line, use `tessellog witness` ([The tessellog command](./cli.md#running-a-witness)).

### Looking after a witness

A witness signs with its own private key. Keep it as safe as a log's key ([Keeping the signer key safe](./keys-and-signing.md#keeping-the-signer-key-safe)).

The store remembers the latest checkpoint the witness cosigned for each log. Back it up, but never restore an older copy. A witness that has forgotten what it signed can be tricked into signing a different history. If you lose the store, start again with a new key ([Backing up and restoring](./operations.md#backing-up-and-restoring)).

The `logs` list says which logs the witness accepts and which keys they sign with. To add a log, or a new key for a log, add it to the list and restart the witness. The first time the witness hears from a log, it accepts the checkpoint it's sent. It checks every later checkpoint against that one.

A witness only accepts checkpoints from logs it knows, and only signs checkpoints that check out, so it's safe to make it publicly reachable. You should still put it behind HTTPS, and rate-limit it so a flood of requests can't take it down.

## Signing subtrees

A witness with an ML-DSA-44 key can also sign **subtrees**: it states that the entries in `[start, end)` of a log, with a given hash, are part of the history it cosigned. [tlog-mirror](https://c2sp.org/tlog-mirror) and Merkle Tree Certificates use these subtree cosignatures. They need ML-DSA-44, because only its signature covers the start and end. The spec is a draft, so this is experimental.

`createSubtreeSigner({ cosigners, logs })` from `@tessellog/witness/experimental` serves `POST …/sign-subtree`. Its cosigners are ML-DSA-44 keys from `parseSubtreeCosignerKey` (`@tessellog/core/experimental`), usually the same keys the witness cosigns with; mount its `handle` beside the witness's, which answers only `add-checkpoint`. The request carries the subtree, its hash, a subtree consistency proof and a checkpoint signed only by the witness: a checkpoint the witness has already cosigned, with the log's signature removed. The witness checks the proof against that checkpoint and replies with the signature. It answers:
- `400`: the request is malformed, the checkpoint doesn't carry exactly one signature, or the subtree is invalid, empty or beyond the checkpoint.
- `403`: the signature isn't from one of its ML-DSA-44 keys, or doesn't verify.
- `404`: the log is unknown.
- `422`: the proof is bad.

On the client side, `createSubtreeSigningClient({ url, verifier })`, also from `@tessellog/witness/experimental`, takes the witness's key from `parseSubtreeVerifierKey`. Its `signSubtree({ start, end, hash, proof, checkpoint })` asks for a subtree cosignature and returns it only once the key verifies it. `subtreeConsistencyProofFromTiles` from `@tessellog/core/experimental` builds the proof from a log's tiles. `tessellog witness` serves `sign-subtree` itself when its key is ML-DSA-44. See [ADR 16](../adr/0016-subtree-cosignatures-and-sign-subtree.md).

## Mirrors (experimental)

A [tlog-mirror](https://c2sp.org/tlog-mirror) is a cosigner that keeps its own copy of a log. It countersigns a checkpoint only once it holds every entry the checkpoint covers, so its signature also says that the log's entries are stored somewhere the log's operator doesn't control. If the log disappears, or stops serving some of its entries, anyone can still read and check them at the mirror. The spec is a draft, so this may change in a minor release ([ADR 17](../adr/0017-tlog-mirror.md)).

### Pushing a log to mirrors

<!-- snippet: witnessing/mirroring.ts -->
```ts
import { createAppender, createMemoryDriver } from "@tessellog/appender";
import { createHttpFetcher, createLogClient } from "@tessellog/client";
import { parseCosignerVerifierKey, parsePolicy, type NoteSigner, type NoteVerifier } from "@tessellog/core";
import { startMirroring } from "@tessellog/witness/experimental";
import { createHash } from "node:crypto";

const mirrorKey = "mirror.example.com+cc6a7036+BJSWyHXUlowI5yd34V1olTNDTWGks3uRj9uDhaOFRtIm";
const mirror = parseCosignerVerifierKey(mirrorKey);
if (!mirror.ok) throw new Error(mirror.error);

export const mirroredAppender = (signer: NoteSigner) => {
  const driver = createMemoryDriver();
  const mirroring = startMirroring({ mirrors: [{ url: "https://mirror.example.com/", verifier: mirror.value }], files: driver });
  const appender = createAppender({ driver, signer, onPublished: mirroring.published });
  const shutdown = async () => {
    await appender.shutdown();
    await mirroring.stop();
  };
  return { appender, shutdown };
};

const policy = parsePolicy(`witness mirror ${mirrorKey}\nquorum mirror\n`);
if (!policy.ok) throw new Error(policy.error);

export const mirrorCopyClient = (logVerifier: NoteVerifier) =>
  createLogClient({
    fetcher: createHttpFetcher({
      baseUrl: `https://mirror.example.com/${createHash("sha256").update(logVerifier.name).digest("hex")}/`,
    }),
    origin: logVerifier.name,
    logVerifier,
    witnessPolicy: policy.value,
  });
```

`startMirroring`, from `@tessellog/witness/experimental`, pushes every checkpoint the appender publishes to each mirror, along with the entries the mirror doesn't hold yet. It reads tiles and entry bundles from `files`, here the driver itself, and hears of each publication through the appender's `onPublished`. Stop it after the appender shuts down. Stopping abandons any push still in progress. This happens in the background: publishing never waits for a mirror, and the mirror's cosignature isn't added to the published checkpoint. Each mirror gets one push at a time. If the log publishes again while a push is running, only the newest checkpoint waits for it, so a slow mirror never builds up a queue. A failed push goes to its `onError` (by default `console.error`), and the next publication tries again. The appender republishes its checkpoint every ten minutes even without new entries (`checkpointRepublishInterval`), so a mirror that was down catches up without help.

Mirroring needs the tlog-tiles entry layout, because that is what a mirror stores. The mirror proves every entry package against the checkpoint, so with any other layout, such as static-ct's, it refuses the entries, and the failure goes to `onError`.

From the command line, give `tessellog serve` the `--mirror` option ([The tessellog command](./cli.md#running-a-mirror-experimental)).

### Reading from a mirror

A mirror serves each log's copy under `/<SHA-256 of the log's name, in hex>/`, in the same tlog-tiles layout as the log. `mirrorCopyClient` above reads the copy with the log's key, and its policy also requires the mirror's cosignature, so `latestCheckpoint()` fails unless the mirror vouches for the checkpoint. Proofs work exactly as they do against the log.

### Running a mirror

<!-- snippet: witnessing/mirror.ts -->
```ts
import { parseCosignerKey, parseVerifierKey } from "@tessellog/core";
import { openPosixMirrorStore } from "@tessellog/driver-posix/experimental";
import { serveNode } from "@tessellog/http/node";
import { createMirror } from "@tessellog/witness/experimental";

const cosigner = parseCosignerKey(process.env["MIRROR_PRIVATE_KEY"] ?? "");
const log = parseVerifierKey("example.com/my-log+afda4ace+AcOem5yfbPSq9fNpNGwfDJ+fU8XvGDaJweXRm65tp4RB");
if (!cosigner.ok || !log.ok) throw new Error("bad mirror configuration");

const mirror = createMirror({
  cosigners: [cosigner.value],
  logs: [{ origin: log.value.name, verifiers: [log.value] }],
  store: await openPosixMirrorStore({ root: "./mirror-state" }),
  onError: console.error,
});

await serveNode({ handler: mirror.handle, port: 2026, host: "0.0.0.0", onError: console.error });
```

`mirror.handle` serves `POST …/add-checkpoint` and `POST …/add-entries`, and reads of each copy. A push takes two steps:
1. `add-checkpoint` moves the mirror's pending checkpoint forward, with a consistency proof, as for a witness. The mirror doesn't cosign it yet. It answers as a witness does.
2. `add-entries` streams the entries up to that checkpoint, 256 at a time, each group with a proof that it belongs to the checkpoint. The mirror checks every group before storing it. Once it holds every entry, and its own tiles reproduce the checkpoint's root, it cosigns the checkpoint and starts serving it.

`add-entries` answers:
- `200`: the copy is complete. The body carries the mirror's cosignature.
- `202`: the mirror took some of the entries and wants the rest in another request. The body says where to carry on.
- `400`: the request is malformed.
- `404`: the log is unknown.
- `409`: the upload doesn't start or end where the mirror expects. The body says what it has.
- `415`: the body isn't `application/octet-stream`, or is compressed with something other than gzip.
- `422`: the log hasn't sent a checkpoint yet, or a group of entries fails its proof.

`openPosixMirrorStore`, from `@tessellog/driver-posix/experimental`, keeps each copy on disk, laid out as the mirror serves it, and locks its directory so a second process can't use it. `createMemoryMirrorStore` is for tests only. You can write your own store by implementing `MirrorStore`. It should pass `describeMirrorStore` from `@tessellog/driver-conformance`.

To run a complete mirror from the command line, use `tessellog mirror` ([The tessellog command](./cli.md#running-a-mirror-experimental)). A mirror can't yet answer `sign-subtree`, or share its key with a witness.

### Looking after a mirror

Look after a mirror's key and store as you would a witness's ([Looking after a witness](#looking-after-a-witness)). The store is also the copy of every log it mirrors, which is the point of running it, so back it up, but never restore an older copy: the mirror would have lost entries it has already vouched for. If you lose the store, start again with a new key.

A mirror only stores entries from logs on its list, and only entries that prove against a checkpoint the log signed, so it's safe to make it publicly reachable. As with a witness, put it behind HTTPS and rate-limit it. Its copies grow with the logs, so watch its disk space.
