import { readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { LogClient } from "@tessellog/client";
import { parsePolicy, parseVerifierKey, type NoteSigner, type Policy, type Result } from "@tessellog/core";
import { describeArtifact } from "./manifest.js";
import { publishRelease } from "./publish.js";
import { verifyDownload } from "./verify-download.js";

export const EXIT_CODES = { verified: 0, failed: 1, incomplete: 2, couldNotRun: 3 } as const;

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

export type PublishedFiles = { readonly manifest: string; readonly proof: string; readonly index: bigint };

export const publishFiles = async ({
  files,
  project,
  version,
  out,
  publisher,
  logUrl,
  client,
  fetch,
}: {
  readonly files: readonly string[];
  readonly project: string;
  readonly version: string;
  readonly out: string;
  readonly publisher: NoteSigner;
  readonly logUrl: string;
  readonly client: Pick<LogClient, "tlogProof">;
  readonly fetch: typeof globalThis.fetch;
}): Promise<Result<PublishedFiles>> => {
  const artifacts = await Promise.all(
    files.map(async (file) => describeArtifact(basename(file), new Uint8Array(await readFile(file)))),
  );
  const released = await publishRelease({
    manifest: { project, version, artifacts },
    publisher,
    logUrl,
    client,
    fetch,
  });
  if (!released.ok) {
    return released;
  }
  const stem = join(out, `${basename(project)}-${version}`);
  const manifest = `${stem}.manifest`;
  const proof = `${stem}.tlog-proof`;
  await writeFile(manifest, released.value.manifest);
  await writeFile(proof, released.value.proof);
  return { ok: true, value: { manifest, proof, index: released.value.index } };
};

export type VerifyCommand = {
  readonly artifactName: string;
  readonly artifact: Uint8Array;
  readonly manifest: string;
  readonly proof: Uint8Array;
  readonly publisherKey: string;
  readonly logKey: string;
  readonly policy?: string | undefined;
  readonly origin?: string | undefined;
};

export type CommandOutcome = { readonly exitCode: ExitCode; readonly line: string };

const cannotVerify = (reason: string): CommandOutcome => ({ exitCode: EXIT_CODES.couldNotRun, line: `cannot verify: ${reason}` });

const policyFrom = (text: string | undefined): Policy | undefined | string => {
  if (text === undefined) {
    return undefined;
  }
  const policy = parsePolicy(text);
  return policy.ok ? policy.value : `invalid policy: ${policy.error}`;
};

export const runVerifyCommand = async (command: VerifyCommand): Promise<CommandOutcome> => {
  const publisher = parseVerifierKey(command.publisherKey);
  if (!publisher.ok) {
    return cannotVerify(`invalid publisher key: ${publisher.error}`);
  }
  const logVerifier = parseVerifierKey(command.logKey);
  if (!logVerifier.ok) {
    return cannotVerify(`invalid log key: ${logVerifier.error}`);
  }
  const witnessPolicy = policyFrom(command.policy);
  if (typeof witnessPolicy === "string") {
    return cannotVerify(witnessPolicy);
  }
  const check = await verifyDownload({
    artifact: { name: command.artifactName, bytes: command.artifact },
    manifest: command.manifest,
    proof: command.proof,
    publisher: publisher.value,
    logVerifier: logVerifier.value,
    ...(command.origin === undefined ? {} : { origin: command.origin }),
    ...(witnessPolicy === undefined ? {} : { witnessPolicy }),
  });
  return { exitCode: EXIT_CODES[check.verdict], line: check.message };
};
