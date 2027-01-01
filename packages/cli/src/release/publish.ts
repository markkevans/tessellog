import type { LogClient } from "@tessellog/client";
import type { TlogProofMaker } from "@tessellog/client/experimental";
import { signNote, type NoteSigner, type NoteVerifier, type Policy } from "@tessellog/core";
import { CANONICAL_DECIMAL } from "../numbers.js";
import { verifyManifestLogged } from "./logged.js";
import { formatManifest, type ReleaseManifest } from "./manifest.js";

export type PublishedRelease = {
  readonly manifest: string;
  readonly proof: Uint8Array;
  readonly index: bigint;
};

export type PublishOutcome =
  | { readonly kind: "published"; readonly release: PublishedRelease }
  | { readonly kind: "failed"; readonly error: string }
  | { readonly kind: "incomplete"; readonly error: string };

const failed = (error: string): PublishOutcome => ({ kind: "failed", error });

export const publishRelease = async ({
  manifest,
  publisher,
  logUrl,
  client,
  proofs,
  logVerifier,
  origin = logVerifier.name,
  witnessPolicy,
  fetch = globalThis.fetch,
}: {
  readonly manifest: ReleaseManifest;
  readonly publisher: NoteSigner;
  readonly logUrl: string;
  readonly client: Pick<LogClient, "latestCheckpoint">;
  readonly proofs: Pick<TlogProofMaker, "make">;
  readonly logVerifier: NoteVerifier;
  readonly origin?: string | undefined;
  readonly witnessPolicy?: Policy | undefined;
  readonly fetch?: typeof globalThis.fetch;
}): Promise<PublishOutcome> => {
  const signed = await signNote({ text: formatManifest(manifest), signers: [publisher] });
  if (!signed.ok) {
    throw new RangeError(signed.error);
  }
  const entry = new TextEncoder().encode(signed.value);
  const response = await fetch(new URL("add", logUrl), { method: "POST", body: entry });
  const body = (await response.text()).trim();
  if (!response.ok) {
    return failed(`the log refused the release: ${response.status} ${body}`);
  }
  if (!CANONICAL_DECIMAL.test(body)) {
    return failed(`the log did not return an index: ${body}`);
  }
  const index = BigInt(body);
  const latest = await client.latestCheckpoint();
  if (!latest.ok) {
    return failed(latest.error);
  }
  if (index >= latest.value.checkpoint.size) {
    return { kind: "incomplete", error: `the log has not yet published the release at index ${index}` };
  }
  const proof = await proofs.make({ index });
  if (!proof.ok) {
    return failed(proof.error);
  }
  const logged = await verifyManifestLogged({ manifest: signed.value, proof: proof.value, logVerifier, origin, witnessPolicy });
  switch (logged.kind) {
    case "verified":
      return { kind: "published", release: { manifest: signed.value, proof: proof.value, index: logged.index } };
    case "incomplete":
      return { kind: "incomplete", error: logged.error };
    case "failed":
      return failed(`the log's proof does not show the release: ${logged.error}`);
  }
};
