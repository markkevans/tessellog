# 3. Checkpoints, notes and keys

*Understanding transparency logs, part 3 of 7. Previous: [Merkle trees and proofs](./merkle-trees-and-proofs.md). Next: [Witnesses and split views](./witnesses-and-split-views.md).*

A proof is checked against a root hash, so a client needs a root it can trust. The log publishes one in a **checkpoint**: a small text file, signed by the log and cosigned by witnesses, saying "this log, at this size, has this root".

## What a checkpoint says

A checkpoint follows [C2SP tlog-checkpoint](https://c2sp.org/tlog-checkpoint). It is a few lines of text:

```text
example.com/my-log
3
NmQuc8JUCrEh46a/lUWwokmCzYMOsT080Z3jzmwCHsE=
```

1. **The origin** names the log. It stops a checkpoint from one log being passed off as another's.
2. **The size** is the number of entries.
3. **The root hash**, written in *base64* (a way of writing binary data as letters, digits, `+` and `/`), which depends on all of them ([part 2](./merkle-trees-and-proofs.md)).

Optional **extension lines** can follow. tessellog's appender writes none.

## Signed notes

The checkpoint is wrapped in a **signed note** ([C2SP signed-note](https://c2sp.org/signed-note)): the text, a blank line, then one signature line per signer.

```text
example.com/my-log
3
NmQuc8JUCrEh46a/lUWwokmCzYMOsT080Z3jzmwCHsE=

— example.com/my-log BoFREbj8ht6x21yTyBJTfOr/H5ITL53++llg4wtH24UTfoODpMj1PJaWNyhY83GlBIlPpWCpYNFlK4ZrpVrXJDg7aAI=
— witness.example.com jEL+7AAAAABpSSAABSXxYbbaGihTlhf0xmbctVrSvrPfp7wAr75PJhl/e9IheCIOiI+n6dr0RLfSn95iKlG7JZIzkxLGoU+yPWxFBQ==
```

Each signature line starts with a long dash (`—`), then the signer's **name**, then base64 of a 4-byte **key ID** followed by the signature. Here, the first line is the log's own signature, and the second is a witness's cosignature.

Signed notes have three useful properties:
- **Anyone can add a signature** without changing the text or the other signatures. That is how witnesses cosign a checkpoint the log already signed.
- **Verifiers ignore signatures from keys they don't know.** A client that only trusts the log's key still accepts a checkpoint with extra cosignatures.
- **The text must be exactly what was signed.** tessellog refuses notes containing invisible control characters or Windows-style line endings, base64 written in a non-standard way, or more than 100 signatures. Each of these could let two different-looking notes carry the same signature.

## Keys

A **verifier key** (the public key) is one line: the name, the key ID in *hex* (digits 0–9 and letters a–f), and base64 of a type byte followed by the key.

```text
example.com/my-log+06815111+AYqI4910CfGV/VLbLTy6XXLKZwm/HZQSG/N0iAG0D29c
```

The key ID is the first 4 bytes of `SHA-256(name ‖ "\n" ‖ type ‖ public key)`. It lets a verifier find the right key quickly, and it commits to the name. A **signer key** (the private key) has the same shape with a `PRIVATE+KEY+` prefix, and must be kept secret.

The type byte says what kind of key it is and what it signs. Ed25519 and ECDSA P-256 are two widely used kinds of digital signature, and ML-DSA-44 is a newer kind, explained below:

| Type | Key | Who uses it | What it signs |
|---|---|---|---|
| `0x01` | Ed25519 | logs | the note text |
| `0x04` | Ed25519 cosignature | witnesses | a timestamp and the checkpoint |
| `0x06` | ML-DSA-44 cosignature | witnesses | a timestamp, the cosigner's name, and the checkpoint's origin, size and root |
| `0x05` | RFC 6962 (ECDSA P-256) | static CT logs | a Certificate Transparency checkpoint (CT calls it a *tree head*) |

**ML-DSA-44** is a *post-quantum* signature algorithm: one designed to stay secure against future quantum computers. A quantum computer that could forge Ed25519 signatures could not forge these. C2SP recommends ML-DSA-44 for new witnesses. Its cosignatures are larger, about 3.2 KB each in base64, against about 100 bytes for Ed25519.

`generateNoteKey` makes a log key, and `generateCosignerKey` makes a witness key of either kind. The [`tessellog keygen`](./cli.md#keys) command writes them to files. See [Keys and signing](./keys-and-signing.md) for rotation and multiple signers.

## Try it

This signs a checkpoint as a log, cosigns it as an ML-DSA-44 witness, and opens it the way a client does: checking the origin and the log's signature, and collecting the witness's cosignature:

<!-- snippet: understanding/checkpoint.ts -->
```ts
import {
  formatCheckpoint,
  generateCosignerKey,
  generateNoteKey,
  leafHash,
  openCheckpoint,
  parseCosignerKey,
  parseCosignerVerifierKey,
  parseSignerKey,
  parseVerifierKey,
  rootHash,
  signNote,
} from "@tessellog/core";

const valueOf = <T>(result: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

const logKeys = valueOf(generateNoteKey({ name: "example.com/my-log" }));
const witnessKeys = valueOf(generateCosignerKey({ name: "witness.example.com", algorithm: "ml-dsa-44" }));

const leaves = ["a", "b", "c"].map((text) => leafHash(new TextEncoder().encode(text)));
const body = formatCheckpoint({ origin: "example.com/my-log", size: 3n, rootHash: rootHash(leaves), extensions: [] });

const signed = valueOf(await signNote({ text: body, signers: [valueOf(parseSignerKey(logKeys.signerKey))] }));
const cosignature = valueOf(await signNote({ text: body, signers: [valueOf(parseCosignerKey(witnessKeys.signerKey))] }));
const witnessed = `${signed}${cosignature.slice(body.length + 1)}`;

const opened = valueOf(
  await openCheckpoint({
    message: new TextEncoder().encode(witnessed),
    origin: "example.com/my-log",
    logVerifier: valueOf(parseVerifierKey(logKeys.verifierKey)),
    otherVerifiers: [valueOf(parseCosignerVerifierKey(witnessKeys.verifierKey))],
  }),
);
console.log(`size ${opened.checkpoint.size}, signed by ${opened.note.verifiedSignatures.map(({ name }) => name).join(" and ")}`);
```

In a running log, the appender signs checkpoints, collects witnesses' cosignatures, and publishes them as the `checkpoint` file ([part 6](./life-of-an-entry.md)).

## What a signed checkpoint proves, and what it doesn't

The log's signature makes the log accountable: it can't later deny a checkpoint it signed. But nothing so far stops it signing two different checkpoints for the same size, one for you and one for everyone else. That is the job of witnesses.

Next: [witnesses and split views](./witnesses-and-split-views.md).
