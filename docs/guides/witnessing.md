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

A witness with an ML-DSA-44 key can also sign **subtrees**: it states that the entries in `[start, end)` of a log, with a given hash, are part of the history it cosigned. [tlog-mirror](https://c2sp.org/tlog-mirror) and Merkle Tree Certificates use these subtree cosignatures. They need ML-DSA-44, because only its signature covers the start and end. An Ed25519 witness answers `sign-subtree` with `501`.

`witness.handle` serves `POST …/sign-subtree` as well as `add-checkpoint`. The request carries the subtree, its hash, a subtree consistency proof and a checkpoint signed only by the witness: a checkpoint the witness has already cosigned, with the log's signature removed. The witness checks the proof against that checkpoint and replies with the signature. It answers:
- `400`: the request is malformed, the checkpoint doesn't carry exactly one signature, or the subtree is invalid, empty or beyond the checkpoint.
- `403`: the signature isn't from one of its ML-DSA-44 keys, or doesn't verify.
- `404`: the log is unknown.
- `422`: the proof is bad.

On the client side, `signSubtree({ start, end, hash, proof, checkpoint })` asks a witness for a subtree cosignature and returns it only once `verifySubtree` accepts it. `subtreeConsistencyProofFromTiles` from `@tessellog/core` builds the proof from a log's tiles. See [ADR 16](../adr/0016-subtree-cosignatures-and-sign-subtree.md).
