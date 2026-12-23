# Keys and signing

A log signs its checkpoints with a private key, the **signer key**, and anyone checks those signatures with the matching public key, the **verifier key** ([part 3](./checkpoints-and-keys.md) explains why). tessellog writes keys in the text form defined by C2SP [signed-note](https://c2sp.org/signed-note):

```
PRIVATE+KEY+example.com/my-log+afda4ace+AY3j…   ← signer key: keep it secret
example.com/my-log+afda4ace+AcOem5yfbPSq9f…     ← verifier key: publish it
```

Each key has three parts:
- **Name.** For a log key, this is the log's **origin**, the first line of every checkpoint.
- **Key ID.** Eight hex digits that bind the name to the public key.
- **Key material.** The key itself, in base64.

## Generating keys

<!-- snippet: keys/generate.ts -->
```ts
import { cosignatureVerifierKeyFrom, generateNoteKey } from "@tessellog/core";

const keys = generateNoteKey({ name: "example.com/my-log" });
if (!keys.ok) throw new Error(keys.error);

console.log(keys.value.signerKey);
console.log(keys.value.verifierKey);

const asWitness = cosignatureVerifierKeyFrom(keys.value.verifierKey);
if (asWitness.ok) console.log(asWitness.value);
```

Names may not be empty, contain `+`, or contain whitespace.

`tessellog keygen` does this from the command line ([The tessellog command](./cli.md#keys)). It writes the private key readable by you alone (file mode `0600`) and refuses to overwrite an existing key.

## Using keys

| You have | Parse it with | You get |
|---|---|---|
| a log's signer key | `signerFromKey` or `parseSignerKey` | a `NoteSigner` for `createAppender({ signer })` |
| a log's verifier key | `verifierFromKey` or `parseVerifierKey` | a `NoteVerifier` for `createLogClient({ logVerifier })` |
| a witness's signer key | `parseCosignerKey` | a `NoteSigner` that makes ML-DSA-44 or Ed25519 cosignatures, depending on the key |
| a witness's cosignature verifier key | `parseCosignerVerifierKey` | a `NoteVerifier` that checks that witness's cosignatures |
| a static-CT P-256 private key | `createRFC6962Signer` | a `NoteSigner` making RFC 6962 tree-head signatures |
| a static-CT verifier key | `parseRFC6962VerifierKey` | a `NoteVerifier` for RFC 6962 signatures |

Every `parse…` function returns a `Result`, so a malformed key is an error you handle, never an exception. Use those for keys that come from someone else. For your own keys, read from a file or an environment variable, `signerFromKey` and `verifierFromKey` are shorter: they ignore surrounding whitespace, such as a file's final newline, and throw a `RangeError` if the key is unusable. No error ever repeats a private key, so it is safe to log.

## Keeping the signer key safe

The signer key is the log's identity. Anyone holding it can sign a different history under your name. Protect it accordingly:
- Load it from a secret store or environment variable, never from source control. With Cloudflare, use `wrangler secret put`. With AWS, use Secrets Manager or Systems Manager (SSM) Parameter Store.
- Give the writer process alone access to it. Readers and witnesses never need it.
- `NoteSigner` is an interface: a `name`, a `keyId` and an async `sign(message)`. You can implement it with a key management service (KMS, such as AWS KMS) or a hardware security module (HSM), which sign without ever revealing the key, as long as it produces Ed25519 signatures.

If the key is ever stolen or leaked, follow the steps in [When things go wrong](./operations.md#when-things-go-wrong).

## Several signers and key rotation

A checkpoint may carry several signatures. `additionalSigners` adds them. They must use the same name as the main signer, because a note's signatures all speak for the same origin.

<!-- snippet: keys/signers.ts -->
```ts
import { createAppender, createMemoryDriver } from "@tessellog/appender";
import { signerFromKey } from "@tessellog/core";

const appender = createAppender({
  driver: createMemoryDriver(),
  signer: signerFromKey(process.env["LOG_PRIVATE_KEY"] ?? ""),
  additionalSigners: [signerFromKey(process.env["LOG_NEXT_PRIVATE_KEY"] ?? "")],
});
await appender.shutdown();
```

To rotate a key without breaking clients:
1. Publish the new verifier key alongside the old one.
2. Sign with both: old as `signer`, new in `additionalSigners`.
3. Once clients trust the new key, swap the roles.
4. Finally drop the old key.

Clients accept any checkpoint signed by their `logVerifier`, and ignore signatures from keys they don't know.

## Witness keys

A witness signs **cosignatures**, not ordinary note signatures. There are two kinds:
- **ML-DSA-44** (key type `0x06`) is post-quantum, and C2SP recommends it for new witnesses. Each cosignature adds about 3.2 KB to a checkpoint.
- **Ed25519** (`cosignature/v1`, key type `0x04`) is compact and widely deployed, and is what Tessera v1.0.4 accepts.

`generateCosignerKey({ name, algorithm })` makes either kind, and `tessellog keygen --mldsa` writes an ML-DSA-44 pair to files. A witness parses its signer key with `parseCosignerKey`. Policies and clients name the witness by its **cosignature verifier key**, which `parseCosignerVerifierKey` reads. For an Ed25519 witness that started from an ordinary note key, `cosignatureVerifierKeyFrom(verifierKey)` derives it, and `keygen` prints it as "as a witness".

<!-- snippet: keys/witness-keys.ts -->
```ts
import { generateCosignerKey, openNote, parseCosignerKey, parseCosignerVerifierKey, signNote } from "@tessellog/core";

const keys = generateCosignerKey({ name: "witness.example.com", algorithm: "ml-dsa-44" });
if (!keys.ok) throw new Error(keys.error);

const cosigner = parseCosignerKey(keys.value.signerKey);
const verifier = parseCosignerVerifierKey(keys.value.verifierKey);
if (!cosigner.ok || !verifier.ok) throw new Error("witness keys did not parse");

const checkpoint = "example.com/my-log\n0\n47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=\n";
const cosigned = await signNote({ text: checkpoint, signers: [cosigner.value] });
if (!cosigned.ok) throw new Error(cosigned.error);

const opened = await openNote({ message: new TextEncoder().encode(cosigned.value), verifiers: [verifier.value] });
if (!opened.ok) throw new Error(opened.error);
console.log(`cosigned by ${opened.value.verifiedSignatures.map(({ name }) => name).join(", ")}`);
```

See [Witnessing](./witnessing.md).
