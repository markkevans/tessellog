import { decodeBase64, encodeBundle, failure, type Result, success } from "@tessellog/core";
import { firstPackageBounds, type PackageBounds } from "./packages.js";
import { addCheckpointBody, CONFLICT, DECIMAL_SIZE, peerFor, postToPeer, type PeerOptions } from "./peer-request.js";
import { verifiedCosignatureLines } from "./signature-lines.js";
import type { CheckpointSubmission } from "./witness-client.js";

export type MirrorSubmission = CheckpointSubmission & {
  readonly entries: (start: bigint, end: bigint) => Promise<readonly Uint8Array[]>;
  readonly subtreeProof: (start: bigint, end: bigint) => Promise<readonly Uint8Array[]>;
};

export type MirrorClient = {
  readonly mirror: (submission: MirrorSubmission, options?: { readonly signal?: AbortSignal }) => Promise<Result<string>>;
};

const ACCEPTED = 202;
const MAX_PACKAGES_PER_REQUEST = 32;
const MAX_ATTEMPTS_WITHOUT_PROGRESS = 3;

const concat = (parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const joined = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  parts.reduce((offset, part) => {
    joined.set(part, offset);
    return offset + part.length;
  }, 0);
  return joined;
};

const uint = (value: bigint | number, bytes: number): Uint8Array =>
  Uint8Array.from({ length: bytes }, (_, i) => Number((BigInt(value) >> BigInt(8 * (bytes - 1 - i))) & 0xffn));

const header = (origin: string, start: bigint, end: bigint, ticket: Uint8Array): Uint8Array<ArrayBuffer> => {
  const name = new TextEncoder().encode(origin);
  return concat([uint(name.length, 1), name, uint(start, 8), uint(end, 8), uint(ticket.length, 2), ticket]);
};

const encodedPackage = async (submission: MirrorSubmission, { tileStart, start, end }: PackageBounds): Promise<Uint8Array<ArrayBuffer>> => {
  const [entries, proof] = await Promise.all([submission.entries(start, end), submission.subtreeProof(tileStart, end)]);
  return concat([encodeBundle(entries), uint(proof.length, 1), ...proof]);
};

type UploadBody = { readonly stream: ReadableStream<Uint8Array<ArrayBuffer>>; readonly failure: () => { readonly error: unknown } | undefined };

const uploadBody = (submission: MirrorSubmission, origin: string, start: bigint, ticket: Uint8Array): UploadBody => {
  const chunks = [
    async () => header(origin, start, submission.size, ticket),
    ...firstPackageBounds(start, submission.size, MAX_PACKAGES_PER_REQUEST).map((bounds) => () => encodedPackage(submission, bounds)),
  ];
  let next = 0;
  let failure: { readonly error: unknown } | undefined = undefined;
  const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull: async (controller) => {
      const chunk = chunks[next];
      next += 1;
      if (chunk === undefined) {
        controller.close();
        return;
      }
      await chunk().then(
        (bytes) => controller.enqueue(bytes),
        (error: unknown) => {
          failure = { error };
          controller.error(error);
        },
      );
    },
  });
  return { stream, failure: () => failure };
};

type MirrorInfo = { readonly pending: bigint; readonly next: bigint; readonly ticket: Uint8Array };

const MIRROR_INFO = /^([0-9]+)\n([0-9]+)\n([A-Za-z0-9+/=]*)\n$/;

const parseMirrorInfo = (body: string): MirrorInfo | undefined => {
  const [, pending, next, ticket = ""] = MIRROR_INFO.exec(body) ?? [];
  const decoded = decodeBase64(ticket);
  return pending === undefined || next === undefined || decoded === undefined
    ? undefined
    : { pending: BigInt(pending), next: BigInt(next), ticket: decoded };
};

const acceptsGzip = (headers: Headers): boolean =>
  (headers.get("accept-encoding") ?? "").split(",").some((encoding) => encoding.trim() === "gzip");

type Progress = { readonly start: bigint; readonly ticket: Uint8Array; readonly stalled: number };

export const createMirrorClient = (options: PeerOptions): MirrorClient => {
  const { verifier } = options;
  const name = verifier.name;
  const peer = peerFor(options, `mirror ${name}`);
  let knownSize = 0n;
  let knownNext = 0n;
  let gzip = false;

  const addCheckpoint = async (submission: MirrorSubmission, oldSize: bigint, signal: AbortSignal | undefined, retried: boolean): Promise<Result<bigint>> => {
    const body = await addCheckpointBody(oldSize, submission);
    const reply = await postToPeer(peer, "add-checkpoint", { body, ...(signal === undefined ? {} : { signal }) });
    if (reply.kind === "failed") {
      return failure(reply.error);
    }
    if (reply.status !== CONFLICT) {
      return reply.ok ? success(submission.size) : failure(`mirror ${name} refused the checkpoint with status ${reply.status}: ${reply.body}`);
    }
    const size = reply.body.trim();
    if (!DECIMAL_SIZE.test(size)) {
      return failure(`mirror ${name} reported a conflict without a valid size: ${reply.body}`);
    }
    if (BigInt(size) > submission.size) {
      return failure(`mirror ${name} has a newer pending checkpoint (${size}) than this one (${submission.size})`);
    }
    return retried
      ? failure(`mirror ${name} kept reporting a different pending size`)
      : addCheckpoint(submission, BigInt(size), signal, true);
  };

  const upload = async (submission: MirrorSubmission, { start, ticket, stalled }: Progress, signal: AbortSignal | undefined): Promise<Result<string>> => {
    const origin = submission.checkpoint.slice(0, submission.checkpoint.indexOf("\n"));
    const body = uploadBody(submission, origin, start, ticket);
    const streamed = {
      body: gzip ? body.stream.pipeThrough(new CompressionStream("gzip")) : body.stream,
      headers: { "content-type": "application/octet-stream", ...(gzip ? { "content-encoding": "gzip" } : {}) },
      duplex: "half",
      ...(signal === undefined ? {} : { signal }),
    };
    const reply = await postToPeer(peer, "add-entries", streamed);
    const broken = body.failure();
    if (broken !== undefined) {
      return Promise.reject(broken.error);
    }
    if (reply.kind === "failed") {
      return failure(reply.error);
    }
    gzip = gzip || acceptsGzip(reply.headers);
    if (reply.status === CONFLICT || reply.status === ACCEPTED) {
      const mirrorInfo = parseMirrorInfo(reply.body);
      if (mirrorInfo === undefined) {
        return failure(`mirror ${name} sent a malformed reply to add-entries: ${reply.body}`);
      }
      if (mirrorInfo.next > submission.size) {
        return failure(`mirror ${name} reported next entry ${mirrorInfo.next}, beyond the checkpoint's ${submission.size} entries`);
      }
      const stalledNow = mirrorInfo.next > start ? 0 : stalled + 1;
      if (stalledNow === MAX_ATTEMPTS_WITHOUT_PROGRESS) {
        return failure(`mirror ${name} kept answering 409 without taking entries (pending ${mirrorInfo.pending}, next entry ${mirrorInfo.next})`);
      }
      return upload(submission, { start: mirrorInfo.next, ticket: mirrorInfo.ticket, stalled: stalledNow }, signal);
    }
    if (!reply.ok) {
      return failure(`mirror ${name} refused the entries with status ${reply.status}: ${reply.body}`);
    }
    const lines = await verifiedCosignatureLines(verifier, submission.checkpoint, reply.body);
    return lines === undefined ? failure(`mirror ${name} returned no valid cosignature`) : success(lines);
  };

  return {
    mirror: async (submission, { signal } = {}) => {
      const pending = await addCheckpoint(submission, knownSize, signal, false);
      if (!pending.ok) {
        return pending;
      }
      knownSize = submission.size;
      const result = await upload(submission, { start: knownNext, ticket: new Uint8Array(), stalled: 0 }, signal);
      if (result.ok) {
        knownNext = submission.size;
      }
      return result;
    },
  };
};
