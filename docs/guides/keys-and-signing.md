# Keys and signing

A log signs its checkpoints with a private key, the **signer key**. Anyone can check those signatures with the matching public key, the **verifier key**. [Part 3](./checkpoints-and-keys.md) explains why. tessellog writes keys in the text form defined by C2SP [signed-note](https://c2sp.org/signed-note):

```
PRIVATE+KEY+example.com/my-log+afda4ace+AY3j…   ← signer key: keep it secret
example.com/my-log+afda4ace+AcOem5yfbPSq9f…     ← verifier key: publish it
```

Each key has three parts:
- the name, which for a log key is the log's **origin** (the first line of every checkpoint);
- the key ID, eight hex digits that bind the name to the public key;
- the key material, which is the key itself in base64.

## Generating keys

<!-- snippet: keys/generate.ts -->
```ts
import { cosignatureVerifierKey, generateNoteKey } from "@tessellog/core";

const keys = generateNoteKey({ name: "example.com/my-log" });
if (!keys.ok) throw new Error(keys.error);

console.log(keys.value.signerKey);
console.log(keys.value.verifierKey);

const asWitness = cosignatureVerifierKey(keys.value.verifierKey);
if (asWitness.ok) console.log(asWitness.value);
```

Names may not be empty, contain `+`, or contain whitespace.

To do this from the command line, use `tessellog keygen` ([The tessellog command](./cli.md#keys)). It writes the private key so that only you can read it (file mode `0600`). It won't overwrite a key that's already there.

## Using keys

| You have | Parse it with | You get |
|---|---|---|
| a log's signer key | `signerFromKey` or `parseSignerKey` | a `NoteSigner` for `createAppender({ signer })` |
| a log's verifier key | `verifierFromKey` or `parseVerifierKey` | a `NoteVerifier` for `createLogClient({ logVerifier })` |
| a witness's signer key | `parseCosignerKey` | a `NoteSigner` that makes ML-DSA-44 or Ed25519 cosignatures, depending on the key |
| a witness's cosignature verifier key | `parseCosignerVerifierKey` | a `NoteVerifier` that checks that witness's cosignatures |
| an ML-DSA-44 witness's signer key, to sign subtrees (experimental) | `parseSubtreeCosignerKey` from `@tessellog/core/experimental` | a `SubtreeCosigner`, which also has `signSubtree` |
| an ML-DSA-44 witness's verifier key, to check subtree cosignatures (experimental) | `parseSubtreeVerifierKey` from `@tessellog/core/experimental` | a `SubtreeVerifier`, which also has `verifySubtree` |
| a static-CT P-256 private key | `createRFC6962Signer` | a `NoteSigner` making RFC 6962 tree-head signatures |
| a static-CT verifier key | `parseRFC6962VerifierKey` | a `NoteVerifier` for RFC 6962 signatures |

Every `parse…` function returns a `Result`. A malformed key comes back as an error for you to handle, and nothing is thrown. Use these for keys that come from someone else.

For your own keys, read from a file or an environment variable, `signerFromKey` and `verifierFromKey` are shorter. They ignore surrounding whitespace, such as a file's final newline. If the key is unusable, they throw a `RangeError`. No error ever repeats a private key, so you can log errors safely.

## Keeping the signer key safe

The signer key is the log's identity. Anyone who holds it can sign a different history under your name, so protect it:
- Load it from a secret store or an environment variable. Never keep it in source control. With Cloudflare, use `wrangler secret put`. With AWS, use Secrets Manager or Systems Manager (SSM) Parameter Store.
- Only the writer process should be able to read it. Readers and witnesses never need it.
- You can use a key management service (KMS) or a hardware security module (HSM), which signs without ever revealing the key. For AWS KMS, use `@tessellog/signer-aws-kms` ([below](#keeping-the-key-in-aws-kms)). For anything else, implement `NoteSigner`: a small interface with a `name`, a `keyId` and an async `sign(message)` that returns an Ed25519 signature ([below](#keeping-the-key-in-another-kms-or-hsm)).

If the key is ever stolen or leaked, follow the steps in [When things go wrong](./troubleshooting.md#the-log-s-private-key-has-been-stolen-or-leaked).

### Keeping the key in AWS KMS

`@tessellog/signer-aws-kms` signs checkpoints with an Ed25519 key that never leaves AWS KMS. Create the key with key spec `ECC_NIST_EDWARDS25519` and key usage `SIGN_VERIFY`, and allow the writer to call `kms:GetPublicKey` and `kms:Sign` on it. Nothing else needs access.

```sh
npm install @tessellog/signer-aws-kms @aws-sdk/client-kms
```

<!-- snippet: keys/kms.ts -->
```ts
import { KMSClient } from "@aws-sdk/client-kms";
import { createAppender } from "@tessellog/appender";
import type { LogDriver } from "@tessellog/appender/driver";
import { createKmsSigner } from "@tessellog/signer-aws-kms";

export const appenderSigningWithKms = async (driver: LogDriver) => {
  const signer = await createKmsSigner({
    client: new KMSClient({ region: "eu-west-2" }),
    keyId: "alias/my-log",
    name: "example.com/my-log",
  });
  console.log(`give clients this verifier key: ${signer.verifierKey}`);
  return createAppender({ driver, signer });
};
```

`createKmsSigner` reads the public key once, and refuses a key of any other type. `verifierKey` is the public half, in the same format as `tessellog keygen`'s `.pub` file: give it to clients, monitors and witnesses. The signer checks every signature KMS returns before using it. Each checkpoint costs one KMS request. With the default intervals, a busy log signs at most once every 10 seconds, about 263,000 requests a month, and an idle one every 10 minutes, about 4,400 a month.

### Keeping the key in another KMS or HSM

For any other service, build the `NoteSigner` yourself. You need the key's Ed25519 public key, as its raw 32 bytes, and a way to ask the service to sign. `ed25519VerifierKey({ name, publicKey })` formats the log's verifier key, the one you publish, and `verifierFromKey` turns it into a verifier, which gives the signer its key ID:

<!-- snippet: keys/hsm-signer.ts -->
```ts
import { ed25519VerifierKey, verifierFromKey, type NoteSigner } from "@tessellog/core";

type Hsm = {
  readonly publicKey: () => Promise<Uint8Array>;
  readonly signEd25519: (message: Uint8Array) => Promise<Uint8Array>;
};

export const hsmSigner = async (hsm: Hsm, name: string): Promise<NoteSigner> => {
  const verifierKey = ed25519VerifierKey({ name, publicKey: await hsm.publicKey() });
  if (!verifierKey.ok) throw new Error(verifierKey.error);
  const verifier = verifierFromKey(verifierKey.value);
  return {
    name,
    keyId: verifier.keyId,
    verifier,
    sign: async (message) => {
      const signature = await hsm.signEd25519(message);
      if (!(await verifier.verify(message, signature))) throw new Error("the HSM returned a signature that does not verify");
      return signature;
    },
  };
};
```

The signer checks each signature before returning it, as `@tessellog/signer-aws-kms` does, so a faulty device can't make the log publish a checkpoint that nobody can verify. Publish `verifierKey.value` as the log's verifier key.

For a static-CT log, `createRFC6962SignerFrom({ name, publicKeyInfo, signTreeHead })` does the same for an ECDSA P-256 key. Give it the key's public key info in DER and a function that returns a DER ECDSA signature, with SHA-256, over the bytes it's given ([Static CT](./static-ct.md)).

## Several signers and key rotation

A checkpoint can carry several signatures. Add the extra ones with `additionalSigners`. They must use the same name as the main signer, because all of a note's signatures speak for the same origin.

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

Clients accept any checkpoint signed by their `logVerifier`. They ignore signatures from keys they don't know.

## Witness keys

A witness signs [cosignatures](./glossary.md) instead of ordinary note signatures. There are two kinds:
- ML-DSA-44 (key type `0x06`) is designed to resist future quantum computers. C2SP recommends it for new witnesses. Each cosignature adds about 3.2 KB to a checkpoint.
- Ed25519 (`cosignature/v1`, key type `0x04`) is compact and widely deployed. It's the kind Tessera v1.0.4 accepts.

`generateCosignerKey({ name, algorithm })` makes either kind. `tessellog keygen --mldsa` writes an ML-DSA-44 pair to files. A witness parses its signer key with `parseCosignerKey`.

Policies and clients name a witness by its **cosignature verifier key**. `parseCosignerVerifierKey` reads it. An Ed25519 witness can start from an ordinary note key. In that case, `cosignatureVerifierKey(verifierKey)` derives the cosignature verifier key, and `keygen` prints it as "as a witness".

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

To run a witness or require cosignatures, see [Witnessing](./witnessing.md).
