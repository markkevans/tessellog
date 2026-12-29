import { openNote, parseCheckpoint, rootHash, verifyGrowth, type Checkpoint, type NoteVerifier } from "@tessellog/core";
import { parseAddCheckpoint, type AddCheckpointRequest } from "./request.js";
import { respond } from "./responses.js";
import type { WitnessedCheckpoint } from "./store.js";

export type WitnessedLog = {
  readonly origin: string;
  readonly verifiers: readonly NoteVerifier[];
};

export type Submission<T extends WitnessedCheckpoint> = {
  readonly log: WitnessedLog;
  readonly checkpoint: Checkpoint;
  readonly text: string;
  readonly note: Uint8Array;
  readonly previous: T | undefined;
};

export const conflict = (size: bigint): Response => respond(409, `${size}\n`, "text/x.tlog.size");

const openSubmitted = async (
  request: AddCheckpointRequest,
  verifiers: readonly NoteVerifier[],
): Promise<{ readonly checkpoint: Checkpoint; readonly text: string } | Response> => {
  const opened = await openNote({ message: request.checkpoint, verifiers });
  if (!opened.ok) {
    return respond(opened.error === "malformed note" ? 400 : 403, opened.error);
  }
  const checkpoint = parseCheckpoint(opened.value.text);
  return checkpoint.ok ? { checkpoint: checkpoint.value, text: opened.value.text } : respond(400, checkpoint.error);
};

const inconsistency = (request: AddCheckpointRequest, checkpoint: Checkpoint, previousRoot: Uint8Array): string | undefined => {
  const verified = verifyGrowth({ older: { size: request.oldSize, rootHash: previousRoot }, newer: checkpoint, proof: request.proof });
  return verified.ok ? undefined : verified.error;
};

export const checkSubmission = async <T extends WitnessedCheckpoint>(
  logs: readonly WitnessedLog[],
  body: Uint8Array,
  latest: (log: WitnessedLog) => Promise<T | undefined>,
): Promise<Submission<T> | Response> => {
  const request = parseAddCheckpoint(body);
  if (!request.ok) {
    return respond(400, request.error);
  }
  const log = logs.find(({ origin }) => origin === request.value.origin);
  if (log === undefined) {
    return respond(404, `unknown log ${request.value.origin}`);
  }
  const submitted = await openSubmitted(request.value, log.verifiers);
  if (submitted instanceof Response) {
    return submitted;
  }
  const { checkpoint, text } = submitted;
  if (request.value.oldSize > checkpoint.size) {
    return respond(400, "old size is larger than the checkpoint");
  }
  const previous = await latest(log);
  const { size, rootHash: root } = previous ?? { size: 0n, rootHash: rootHash([]) };
  if (request.value.oldSize !== size) {
    return conflict(size);
  }
  const problem = inconsistency(request.value, checkpoint, root);
  return problem === undefined ? { log, checkpoint, text, note: request.value.checkpoint, previous } : respond(422, problem);
};
