# 3. Checkpoints, notes and keys

*Understanding transparency logs, part 3 of 7. Previous: [Merkle trees and proofs](./merkle-trees-and-proofs.md). Next: [Witnesses and split views](./witnesses-and-split-views.md).*

A proof is checked against a root hash, so you need a root you can trust. The log publishes one in a small text file called a **checkpoint**. It says "this log, at this size, has this root". The log signs it, and [witnesses](./glossary.md) cosign it.

## What a checkpoint says

A checkpoint is a few lines of text, in the format set by [C2SP tlog-checkpoint](https://c2sp.org/tlog-checkpoint):

```text
example.com/my-log
3
NmQuc8JUCrEh46a/lUWwokmCzYMOsT080Z3jzmwCHsE=
```

1. The first line is the **origin**, the log's name. It stops a checkpoint from one log being passed off as another's.
2. The second line is the **size**, the number of entries.
3. The third line is the **root hash**, which depends on every entry ([part 2](./merkle-trees-and-proofs.md)). It's written in *base64*. Base64 writes binary data as letters, digits, `+` and `/`.

Optional **extension lines** can follow. tessellog's appender doesn't write any.

## Signed notes

The checkpoint is wrapped in a **signed note**, defined by [C2SP signed-note](https://c2sp.org/signed-note). A signed note is the text, a blank line, then one signature line for each signer.

```text
example.com/my-log
3
NmQuc8JUCrEh46a/lUWwokmCzYMOsT080Z3jzmwCHsE=

— example.com/my-log BoFREbj8ht6x21yTyBJTfOr/H5ITL53++llg4wtH24UTfoODpMj1PJaWNyhY83GlBIlPpWCpYNFlK4ZrpVrXJDg7aAI=
— witness.example.com jEL+7AAAAABpSSAABSXxYbbaGihTlhf0xmbctVrSvrPfp7wAr75PJhl/e9IheCIOiI+n6dr0RLfSn95iKlG7JZIzkxLGoU+yPWxFBQ==
```

Each signature line starts with a long dash (`—`) and the signer's **name**. Then comes base64 of a 4-byte **key ID** followed by the signature. In this example the first line is the log's own signature. The second is a witness's cosignature.

Three properties of signed notes matter here.

Anyone can add a signature without changing the text or the other signatures. That's how witnesses cosign a checkpoint the log has already signed.

A verifier ignores signatures from keys it doesn't know. So a client that only trusts the log's key still accepts a checkpoint with extra cosignatures.

The text must be exactly what was signed. tessellog refuses a note with invisible control characters, Windows-style line endings, base64 written in a non-standard way, or more than 100 signatures. Any of these could let two different-looking notes carry the same signature.

## Keys

The public key is called a **verifier key**. It's one line with three parts: the name, the key ID in *hex*, and base64 of a type byte followed by the key. Hex writes bytes with the digits 0–9 and the letters a–f.

```text
example.com/my-log+06815111+AYqI4910CfGV/VLbLTy6XXLKZwm/HZQSG/N0iAG0D29c
```

The key ID is the first 4 bytes of `SHA-256(name ‖ "\n" ‖ type ‖ public key)`. It lets a verifier find the right key quickly, and it commits to the name.

The private key is called a **signer key**. It has the same shape with a `PRIVATE+KEY+` prefix. Keep it secret.

The type byte says what kind of key it is and what it signs. Ed25519 and ECDSA P-256 are two widely used kinds of digital signature. ML-DSA-44 is a newer kind, explained below the table.

| Type | Key | Who uses it | What it signs |
|---|---|---|---|
| `0x01` | Ed25519 | logs | the note text |
| `0x04` | Ed25519 cosignature | witnesses | a timestamp and the checkpoint |
| `0x06` | ML-DSA-44 cosignature | witnesses | a timestamp, the cosigner's name, and the checkpoint's origin, size and root |
| `0x05` | RFC 6962 (ECDSA P-256) | static CT logs | a Certificate Transparency checkpoint (CT calls it a *tree head*) |

**ML-DSA-44** is a *post-quantum* signature algorithm. It's designed to stay secure against future quantum computers. A quantum computer that could forge Ed25519 signatures couldn't forge these. C2SP recommends ML-DSA-44 for new witnesses. Its cosignatures are larger, about 3.2 KB each in base64, compared with about 100 bytes for Ed25519.

`generateNoteKey` makes a log key. `generateCosignerKey` makes a witness key of either kind. The [`tessellog keygen`](./cli.md#keys) command writes them to files. For rotation and multiple signers, see [Keys and signing](./keys-and-signing.md).

## Try it

This example signs a checkpoint as a log and cosigns it as an ML-DSA-44 witness. Then it opens the checkpoint the way a client does. It checks the origin and the log's signature, and collects the witness's cosignature.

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

In a running log, the appender does this for you. It signs each checkpoint, collects the witnesses' cosignatures and publishes the result as the `checkpoint` file ([part 6](./life-of-an-entry.md)).

## What a signed checkpoint proves, and what it doesn't

The log's signature makes the log accountable. It can't later deny a checkpoint it signed. But nothing so far stops it signing two different checkpoints for the same size, one for you and one for everyone else. Witnesses deal with that.

Next: [witnesses and split views](./witnesses-and-split-views.md).
