# Witnessing

A signed checkpoint proves *the log* said something. It does not prove the log said the same thing to everyone. A **split view**, showing one history to some clients and another to the rest, is the attack a log signature alone cannot stop.

**Witnesses** close that gap. A witness:
- remembers the latest checkpoint it has seen for each log;
- cosigns a new checkpoint only if it can verify that the new one extends the old one.

A client that requires countersignatures (*cosignatures*) from enough independent witnesses (the *quorum*) knows that, unless all of those witnesses conspire together, everyone is seeing the same log.

tessellog implements:
- C2SP [tlog-witness](https://c2sp.org/tlog-witness), how a log sends a witness a checkpoint to countersign;
- [tlog-cosignature](https://c2sp.org/tlog-cosignature): ML-DSA-44 (designed to resist future quantum computers) and Ed25519 `cosignature/v1` cosignatures;
- [tlog-policy](https://c2sp.org/tlog-policy), the quorum rules.

## Finding witnesses

Witnesses only protect anyone if they are run by people other than you, so you need to find some.
- **The public witness network.** Independent organisations run witnesses for public logs. The ones listed at [witness-network.org](https://witness-network.org) follow the same C2SP witness standard that tessellog uses. Its [participation page](https://witness-network.org/participate) explains how to ask for a log to be witnessed. Check its current instructions before you apply.
- **People you already work with.** Partners, customers or other projects can each run a witness for each other's logs. tessellog includes a complete witness ([Running a witness](#running-a-witness)), and [`tessellog witness`](./cli.md#running-a-witness) runs one from the command line.
- **Your own witnesses, as a start.** A witness you run yourself, on separate infrastructure, catches some failures, such as a compromised log server. It can't protect against you, so add independent ones when you can.

**Without any witnesses,** a log still proves that records are in it and that its history only grew, for everyone who checks it. What it can't prove is that everyone is being shown the same log ([part 4](./witnesses-and-split-views.md)).

## Policies

A policy names the witnesses and how many must agree:

```
witness W1 example.com/witness+b23d4f67+BEVLyBUt… https://witness.example.com/
witness W2 example.org/witness+c3acd4d0+BEgafMlE… https://witness.example.org/
group either any W1 W2
quorum either
```

- `witness NAME KEY [URL]`: the key is the witness's **cosignature** verifier key: ML-DSA-44 (type `0x06`) or Ed25519 (type `0x04`). See [witness keys](./keys-and-signing.md#witness-keys). The URL is where checkpoints are submitted.
- `group NAME any|all|N MEMBERS…`: groups can contain witnesses or other groups.
- `quorum NAME`: the witness or group that must be satisfied.

`parsePolicy(text)` checks the policy against the spec's rules, such as names defined before use and no duplicate members. It returns a `Result`.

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

At each checkpoint interval, the appender sends the new checkpoint, all at once, to every witness the quorum refers to, each with a consistency proof from the size that witness last saw. Witnesses the quorum never uses are not contacted, and nor is any witness under `quorum none`. Cosignatures that verify are attached, and the checkpoint is published only when the quorum is met.

- `timeout` (1,000ms by default) bounds each round.
- If the quorum is not met, nothing is published, and the previous checkpoint stays current. `failOpen: true` publishes anyway, with whatever cosignatures arrived. Use it only if availability matters more than split-view protection.
- Every witness in the policy needs a URL. Policies for clients may omit URLs.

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

`witness.handle` is a [fetch-style handler](./glossary.md) (a function from a web request to a response) for `POST …/add-checkpoint`. It checks requests in the order the spec requires, answering with these statuses:
- `400`: the request is malformed.
- `404`: the log is unknown.
- `403`: the log's signature is bad.
- `409`: the old size doesn't match. The body carries the size the witness has.
- `422`: the consistency proof is bad.

It cosigns only after updating its store with a compare-and-swap ("record this checkpoint, but only if the last one is still the one I checked against"), so two checkpoints sent at the same moment can never both be accepted.

The store matters. A witness that forgets what it has seen can be tricked into cosigning a rollback. `openPosixWitnessStore` keeps each log's latest checkpoint durably and locks its directory against a second process. `createMemoryWitnessStore` is for tests only. Other stores implement `WitnessStore` (`latest` and `advance`) and should pass `describeWitnessStore` from `@tessellog/driver-conformance`.

The `tessellog witness` command runs a complete witness from the command line ([The tessellog command](./cli.md#running-a-witness)).

### Looking after a witness

- **Its private key.** A witness signs with its own key. Keep it as safe as a log's key ([Keeping the signer key safe](./keys-and-signing.md#keeping-the-signer-key-safe)).
- **Its store.** The store remembers the latest checkpoint it cosigned for each log. Back it up, but never restore an older copy. A witness that has forgotten what it signed can be tricked into signing a different history. If the store is lost, start again with a new key ([Backing up and restoring](./operations.md#backing-up-and-restoring)).
- **Which logs it witnesses.** The `logs` list says which logs the witness accepts and which keys they sign with. To add a log, or a log's new key, add it to the list and restart the witness. For a log it hasn't seen before, it accepts the first checkpoint it is sent, then checks every later one against it.
- **Who can reach it.** A witness only accepts checkpoints from the logs it knows and only signs checkpoints that check out, so it is safe to expose. Still put it behind HTTPS, and rate-limit it so a flood of requests can't take it down.

## Not yet supported

- **The optional `sign-subtree` endpoint**, and subtree cosignatures, which only ML-DSA-44 supports.
