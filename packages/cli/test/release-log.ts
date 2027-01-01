import { createAppender, createMemoryDriver, type Appender } from "@tessellog/appender";
import { createHttpFetcher, createLogClient, type LogClient, type LogClientOptions } from "@tessellog/client";
import { createTlogProofMaker, type TlogProofMaker } from "@tessellog/client/experimental";
import { generateNoteKey, parseSignerKey, parseVerifierKey, type NoteSigner, type NoteVerifier } from "@tessellog/core";
import { createLogHandler } from "@tessellog/http";
import { describeArtifact, type ReleaseManifest } from "../src/experimental.js";

export const LOG_ORIGIN = "releases.example";
export const LOG_URL = "https://releases.example/";

export type Keys = { readonly signer: NoteSigner; readonly verifier: NoteVerifier; readonly verifierKey: string };

export const keysFor = (name: string, seedByte: number): Keys => {
  const keys = generateNoteKey({ name, seed: new Uint8Array(32).fill(seedByte) });
  if (!keys.ok) throw new Error(keys.error);
  const signer = parseSignerKey(keys.value.signerKey);
  const verifier = parseVerifierKey(keys.value.verifierKey);
  if (!signer.ok || !verifier.ok) throw new Error("keys did not parse");
  return { signer: signer.value, verifier: verifier.value, verifierKey: keys.value.verifierKey };
};

export const logKeys = keysFor(LOG_ORIGIN, 11);
export const maintainer = keysFor("example.com/widget/releases", 12);
export const thief = keysFor("example.com/widget/releases", 13);

export const artifactBytes = (name: string): Uint8Array => new TextEncoder().encode(`contents of ${name}`);

export const releaseOf = (version: string, names: readonly string[] = [`widget-${version}.tar.gz`]): ReleaseManifest => ({
  project: "example.com/widget",
  version,
  artifacts: names.map((name) => describeArtifact(name, artifactBytes(name))),
});

export type ReleaseLog = {
  readonly appender: Appender;
  readonly fetch: typeof fetch;
  readonly client: LogClient;
  readonly proofs: TlogProofMaker;
};

export const withReleaseLog = async (test: (log: ReleaseLog) => Promise<void>): Promise<void> => {
  const appender = createAppender({
    driver: createMemoryDriver(),
    signer: logKeys.signer,
    batching: { writeAtSize: 1 },
    checkpointInterval: 10,
  });
  const handler = createLogHandler({ appender });
  const serve: typeof fetch = async (input, init) => handler(new Request(input, init));
  const clientOptions: LogClientOptions = {
    fetcher: createHttpFetcher({ baseUrl: LOG_URL, fetch: serve }),
    origin: LOG_ORIGIN,
    logVerifier: logKeys.verifier,
  };
  try {
    await test({ appender, fetch: serve, client: createLogClient(clientOptions), proofs: createTlogProofMaker(clientOptions) });
  } finally {
    await appender.shutdown();
  }
};
