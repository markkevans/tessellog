import type { LogClient } from "@tessellog/client";
import { signNote, type NoteSigner } from "@tessellog/core";
import { CANONICAL_DECIMAL } from "../numbers.js";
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
  fetch = globalThis.fetch,
}: {
  readonly manifest: ReleaseManifest;
  readonly publisher: NoteSigner;
  readonly logUrl: string;
  readonly client: Pick<LogClient, "latestCheckpoint" | "proveInclusion" | "tlogProof">;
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
  const { checkpoint } = latest.value;
  if (index >= checkpoint.size) {
    return { kind: "incomplete", error: `the log has not yet published the release at index ${index}` };
  }
  const logged = await client.proveInclusion({ entry, index, checkpoint });
  if (!logged.ok) {
    return failed(`the log's entry at index ${index} is not the release: ${logged.error}`);
  }
  const proof = await client.tlogProof({ index });
  return proof.ok ? { kind: "published", release: { manifest: signed.value, proof: proof.value, index } } : failed(proof.error);
};
