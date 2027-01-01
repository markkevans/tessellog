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
