# Logging sensitive data

Anyone can download every entry in a log, and nobody can remove one, not even you. So never put personal data, secrets or confidential content in an entry.

Log a **commitment** instead. A commitment is a [hash](./merkle-trees-and-proofs.md#hashes) of the record. It ties you to the record without revealing it. You keep the record yourself. When someone needs to check it, you hand it over, and they can prove it was logged and hasn't changed.

## Why a plain hash is not enough

A hash hides a record only if the record is hard to guess. Many records are easy to guess, such as an email address, a yes-or-no decision, an amount or a date. Anyone can hash every likely value and compare the results with your entries. If `SHA-256("approved")` is in your log, everyone can see that something was approved.

A **salt** prevents this. A salt is 16 random bytes that you add to the record before hashing. Make a fresh one for every record, and keep it with the record. Someone without the salt can't check a guess, because they would have to try every possible salt as well.

## A salted commitment

The entry is `SHA-256(domain ‖ salt ‖ record)`. That's the hash of three things joined together, in this order.
- The domain names your application and the version of your record format. It stops a commitment made for one purpose being passed off as one for another.
- The salt is 16 random bytes, fresh for every record. Make it with a secure random generator, such as `crypto.getRandomValues`.
- The record is your data, encoded the same way every time.

This example logs a commitment and makes an offline proof for it. This kind of proof is a *tlog proof*, which is experimental while its standard is a draft ([Verifying and monitoring](./verifying.md#offline-proofs-experimental)). The example then shows that the record and its salt verify, and that a guess without the salt doesn't:

<!-- snippet: privacy/salted-commitments.ts -->
```ts
import { createAppender, createMemoryDriver } from "@tessellog/appender";
import { createTlogProofMaker } from "@tessellog/client/experimental";
import { generateNoteKey, leafHash, parseSignerKey, parseVerifierKey } from "@tessellog/core";
import { verifyTlogProof } from "@tessellog/core/experimental";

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

const proofs = createTlogProofMaker({ fetcher: appender.reader, origin: "example.com/approvals", logVerifier: verifier.value });
const proof = await proofs.make({ index });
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

To prove a record was logged, hand over the record, its salt and a tlog proof (experimental). The checker then:
1. recomputes the commitment from the domain, salt and record;
2. checks the proof against it with `verifyTlogProof`, the log's key and, ideally, a witness policy.

Reveal a record only to the people who need to see it. Once a record and its salt are out, anyone who has them can check them against the log.

## Deleting a record

You can't delete an entry from the log, but you can delete the record and its salt from your own storage. The log then holds only 32 bytes that nobody can link to anything. This is how a log can live alongside requests to erase data. Whether it meets a particular legal requirement is a question for your lawyers.

## Rules of thumb

- **Encode records the same way every time.** The same record must always produce the same bytes, or a revealed record won't match its commitment. For JSON, use a canonical form such as [RFC 8785](https://www.rfc-editor.org/rfc/rfc8785) (JCS), or use a fixed binary encoding.
- **Keep salts as private as the records.** Anyone with a salt can check a guess at its record.
- **Use one domain for each application and format version.** Change it when the record format changes.
- **Think about what else leaks.** Every commitment is 32 bytes, so entries don't reveal sizes. But the time an entry appears is public, and so is how many entries appear together.
- **Deduplicate before you commit.** Salts make identical records produce different entries, so [antispam](./antispam.md) can't spot repeats. Check for duplicates in your own records.

The [`agent-audit`](../../examples/agent-audit) example applies all of this to an AI agent's audit trail.
