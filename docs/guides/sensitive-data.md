# Logging sensitive data

A transparency log is public and permanent. Anyone can download every entry, and nobody, including you, can remove one. So an entry must never hold personal data, secrets or confidential content.

Log a **commitment** instead: a [hash](./merkle-trees-and-proofs.md#hashes) (a short fingerprint) of the record, which binds you to it without revealing it. You keep the record. When someone needs to check it, you hand it over, and they can prove it was logged and has not changed.

## Why a plain hash is not enough

A hash hides a record only if the record is hard to guess. Many are not: an email address, a yes-or-no decision, an amount, a date. Anyone can hash every likely value and compare it with your entries. If `SHA-256("approved")` is in your log, everyone can see that something was approved.

A **salt** stops this. Before hashing, add 16 random bytes, fresh for every record, and keep them with the record. Without the salt, a guess can't be checked, because every possible salt would have to be tried as well.

## A salted commitment

The entry is `SHA-256(domain ‖ salt ‖ record)`: the hash of three things joined together, one after the other:
- **The domain** names your application and the version of your record format, so that a commitment made for one purpose can't be passed off as one for another.
- **The salt** is 16 random bytes, made with a secure random generator (such as `crypto.getRandomValues`), fresh for every record.
- **The record** is your data, encoded the same way every time.

This example logs a commitment and makes an offline proof for it, a *tlog proof* ([Verifying and monitoring](./verifying.md#offline-proofs-experimental); experimental while its standard is a draft). It then shows that the record and its salt verify, and that a guess without the salt does not:

<!-- snippet: privacy/salted-commitments.ts -->
```ts
import { createAppender, createMemoryDriver } from "@tessellog/appender";
import { createLogClient } from "@tessellog/client";
import { generateNoteKey, leafHash, parseSignerKey, parseVerifierKey, verifyTlogProof } from "@tessellog/core";

const DOMAIN = new TextEncoder().encode("example.com/approvals/v1\0");
const SALT_BYTES = 16;

export const commitmentTo = async (record: Uint8Array, salt: Uint8Array): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", await new Blob([DOMAIN, Uint8Array.from(salt), Uint8Array.from(record)]).arrayBuffer()));

export const newSalt = (): Uint8Array => crypto.getRandomValues(new Uint8Array(SALT_BYTES));

const keys = generateNoteKey({ name: "example.com/approvals" });
if (!keys.ok) throw new Error(keys.error);
const signer = parseSignerKey(keys.value.signerKey);
const verifier = parseVerifierKey(keys.value.verifierKey);
if (!signer.ok || !verifier.ok) throw new Error("generated keys did not parse");

const appender = createAppender({ driver: createMemoryDriver(), signer: signer.value, checkpointInterval: 100 });

const record = new TextEncoder().encode('{"applicant":"alice@example.com","decision":"approved"}');
const salt = newSalt();
const { index } = await appender.add(await commitmentTo(record, salt));
await appender.awaitPublication(index);

const client = createLogClient({ fetcher: appender.reader, origin: "example.com/approvals", logVerifier: verifier.value });
const proof = await client.tlogProof({ index });
if (!proof.ok) throw new Error(proof.error);

const revealed = await verifyTlogProof({
  proof: proof.value,
  leafHash: leafHash(await commitmentTo(record, salt)),
  origin: "example.com/approvals",
  logVerifier: verifier.value,
});
if (revealed.kind !== "verified") throw new Error(`the record and its salt should verify: ${revealed.kind}`);

const guess = new TextEncoder().encode('{"applicant":"alice@example.com","decision":"rejected"}');
const guessed = await verifyTlogProof({
  proof: proof.value,
  leafHash: leafHash(await commitmentTo(guess, newSalt())),
  origin: "example.com/approvals",
  logVerifier: verifier.value,
});
if (guessed.kind !== "failed") throw new Error("a guess without the salt must not verify");

await appender.shutdown();
```

## Revealing a record

To prove a record was logged, hand over three things: the record, its salt and a tlog proof (experimental). The checker:
1. recomputes the commitment from the domain, salt and record;
2. checks the proof against it with `verifyTlogProof`, the log's key and, ideally, a witness policy.

Reveal only to the people who need to see the record. Once a record and its salt are out, anyone who has them can check them against the log.

## Deleting a record

You can't delete an entry from the log, but you can delete the record and its salt from your own storage. What is left in the log is 32 bytes that nobody can link to anything. This is how a log can coexist with requests to erase data. Whether it meets a particular legal requirement is a question for your lawyers.

## Rules of thumb

- **Encode records the same way every time.** The same record must always produce the same bytes, or a revealed record won't match its commitment. For JSON, use a canonical form such as [RFC 8785](https://www.rfc-editor.org/rfc/rfc8785) (JCS), or a fixed binary encoding.
- **Keep salts as private as the records.** A salt next to its record is the key to checking a guess.
- **Use a domain per application and format version.** Change it when the record format changes.
- **Think about what else leaks.** Every commitment is 32 bytes, so entries don't reveal sizes. But the time an entry appears, and how many entries appear together, are public.
- **See it in a full application.** The [`agent-audit`](../../examples/agent-audit) example applies all of this to an AI agent's audit trail.
- **Deduplicate before you commit.** Salts make identical records produce different entries, so [antispam](./antispam.md) can't spot repeats. Check for duplicates in your own records.
