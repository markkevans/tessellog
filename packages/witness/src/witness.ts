import { signNote, type NoteSigner } from "@tessellog/core";
import { checkSubmission, conflict, type WitnessedLog } from "./checkpoint-submission.js";
import { guarded, readCappedBody, respond } from "./responses.js";
import type { WitnessStore } from "./store.js";

export type { WitnessedLog } from "./checkpoint-submission.js";

export type WitnessOptions = {
  readonly cosigners: readonly NoteSigner[];
  readonly logs: readonly WitnessedLog[];
  readonly store: WitnessStore;
  readonly onError?: (error: unknown) => void;
  readonly maxRequestBytes?: number;
};

export type Witness = {
  readonly handle: (request: Request) => Promise<Response>;
};

const cosign = async (
  cosigners: readonly NoteSigner[],
  text: string,
  onError: (error: unknown) => void,
): Promise<Response> => {
  const signed = await signNote({ text, signers: cosigners });
  if (!signed.ok) {
    onError(new Error(`cannot cosign: ${signed.error}`));
    return respond(500, "internal error");
  }
  return respond(200, signed.value.slice(text.length + 1));
};

const addCheckpoint = async ({ cosigners, logs, store, onError = console.error }: WitnessOptions, body: Uint8Array): Promise<Response> => {
  const submission = await checkSubmission(logs, body, ({ origin }) => store.latest(origin));
  if (submission instanceof Response) {
    return submission;
  }
  const { log, checkpoint, text, previous } = submission;
  const advanced = await store.advance(log.origin, previous?.size ?? 0n, checkpoint);
  if (!advanced) {
    return conflict((await store.latest(log.origin))?.size ?? 0n);
  }
  return cosign(cosigners, text, onError);
};

const ENDPOINTS = new Map([["/add-checkpoint", addCheckpoint]]);

const route = async (options: WitnessOptions, request: Request): Promise<Response> => {
  const path = new URL(request.url).pathname;
  const [name, endpoint] = [...ENDPOINTS].find(([suffix]) => path.endsWith(suffix)) ?? [];
  if (name === undefined || endpoint === undefined) {
    return respond(404, "not found");
  }
  if (request.method !== "POST") {
    return respond(405, `${name.slice(1)} requires POST`);
  }
  const body = await readCappedBody(request, options.maxRequestBytes);
  return body instanceof Response ? body : endpoint(options, body);
};

export const createWitness = (options: WitnessOptions): Witness => ({
  handle: guarded((request) => route(options, request), options.onError),
});
