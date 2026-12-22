import { leafHash, openNote, verifyTlogProof, type NoteVerifier, type Policy } from "@tessellog/core";
import { describeArtifact, parseManifest } from "./manifest.js";

export type DownloadVerdict = "verified" | "failed" | "incomplete";

export type DownloadCheck = { readonly verdict: DownloadVerdict; readonly message: string };

export type Download = { readonly name: string; readonly bytes: Uint8Array };

const failed = (reason: string): DownloadCheck => ({ verdict: "failed", message: `failed: ${reason}` });

export const verifyDownload = async ({
  artifact,
  manifest,
  proof,
  publisher,
  logVerifier,
  origin = logVerifier.name,
  witnessPolicy,
}: {
  readonly artifact: Download;
  readonly manifest: string;
  readonly proof: Uint8Array;
  readonly publisher: NoteVerifier;
  readonly logVerifier: NoteVerifier;
  readonly origin?: string;
  readonly witnessPolicy?: Policy;
}): Promise<DownloadCheck> => {
  const manifestBytes = new TextEncoder().encode(manifest);
  const signed = await openNote({ message: manifestBytes, verifiers: [publisher] });
  if (!signed.ok) {
    return failed(`the manifest is not signed by ${publisher.name}: ${signed.error}`);
  }
  const release = parseManifest(signed.value.text);
  if (!release.ok) {
    return failed(release.error);
  }
  const { project, version, artifacts } = release.value;
  const listed = artifacts.find(({ name }) => name === artifact.name);
  if (listed === undefined) {
    return failed(`${artifact.name} is not part of ${project} ${version}`);
  }
  const downloaded = describeArtifact(artifact.name, artifact.bytes);
  if (downloaded.sha256 !== listed.sha256 || downloaded.size !== listed.size) {
    return failed(`${artifact.name} does not match the manifest`);
  }
  const logged = await verifyTlogProof({
    proof,
    leafHash: leafHash(manifestBytes),
    origin,
    logVerifier,
    ...(witnessPolicy === undefined ? {} : { witnessPolicy }),
  });
  switch (logged.kind) {
    case "verified":
      return {
        verdict: "verified",
        message: `verified: ${artifact.name} is ${project} ${version}, signed by ${publisher.name} and logged at index ${logged.index} of ${origin}`,
      };
    case "incomplete":
      return { verdict: "incomplete", message: `incomplete: ${logged.error}` };
    case "failed":
      return failed(`the manifest is not proven to be in the log: ${logged.error}`);
  }
};
