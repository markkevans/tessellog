import { leafHash, type NoteVerifier, type Policy } from "@tessellog/core";
import { verifyTlogProof, type TlogProofVerdict } from "@tessellog/core/experimental";

export const verifyManifestLogged = ({
  manifest,
  proof,
  logVerifier,
  origin = logVerifier.name,
  witnessPolicy,
}: {
  readonly manifest: string;
  readonly proof: Uint8Array;
  readonly logVerifier: NoteVerifier;
  readonly origin?: string | undefined;
  readonly witnessPolicy?: Policy | undefined;
}): Promise<TlogProofVerdict> =>
  verifyTlogProof({
    proof,
    leafHash: leafHash(new TextEncoder().encode(manifest)),
    origin,
    logVerifier,
    ...(witnessPolicy === undefined ? {} : { witnessPolicy }),
  });
