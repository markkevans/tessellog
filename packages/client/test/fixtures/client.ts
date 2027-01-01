import type { NoteVerifier, Policy } from "@tessellog/core";
import { createTlogProofMaker, type TlogProofMaker } from "../../src/experimental.js";
import { createHttpFetcher, createLogClient, type CheckpointStore, type LogClient, type LogClientOptions } from "../../src/index.js";
import { LOG_KEY_NAME, logVerifier } from "./keys.js";
import { BASE_URL, fakeServer } from "./served-log.js";

type Overrides = {
  readonly origin?: string;
  readonly logVerifier?: NoteVerifier;
  readonly witnessPolicy?: Policy;
  readonly trustStore?: CheckpointStore;
};

const optionsFor = (files: ReadonlyMap<string, Uint8Array>, overrides?: Overrides): LogClientOptions => ({
  fetcher: createHttpFetcher({ baseUrl: BASE_URL, fetch: fakeServer(files).fetch }),
  origin: LOG_KEY_NAME,
  logVerifier: logVerifier(),
  ...overrides,
});

export const clientFor = (files: ReadonlyMap<string, Uint8Array>, overrides?: Overrides): LogClient =>
  createLogClient(optionsFor(files, overrides));

export const proofMakerFor = (files: ReadonlyMap<string, Uint8Array>, overrides?: Overrides): TlogProofMaker =>
  createTlogProofMaker(optionsFor(files, overrides));
