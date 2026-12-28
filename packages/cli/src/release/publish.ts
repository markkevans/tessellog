import type { LogClient } from "@tessellog/client";
import { signNote, type NoteSigner, type Result } from "@tessellog/core";
import { CANONICAL_DECIMAL } from "../numbers.js";
import { formatManifest, type ReleaseManifest } from "./manifest.js";

export type PublishedRelease = {
  readonly manifest: string;
  readonly proof: Uint8Array;
  readonly index: bigint;
};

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
  readonly client: Pick<LogClient, "tlogProof">;
  readonly fetch?: typeof globalThis.fetch;
}): Promise<Result<PublishedRelease>> => {
  const signed = await signNote({ text: formatManifest(manifest), signers: [publisher] });
  if (!signed.ok) {
    throw new RangeError(signed.error);
  }
  const response = await fetch(new URL("add", logUrl), {
    method: "POST",
    body: new TextEncoder().encode(signed.value),
  });
  const body = (await response.text()).trim();
  if (!response.ok) {
    return { ok: false, error: `the log refused the release: ${response.status} ${body}` };
  }
  if (!CANONICAL_DECIMAL.test(body)) {
    return { ok: false, error: `the log did not return an index: ${body}` };
  }
  const index = BigInt(body);
  const proof = await client.tlogProof({ index });
  return proof.ok ? { ok: true, value: { manifest: signed.value, proof: proof.value, index } } : proof;
};
