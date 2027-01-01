import {
  decodeBundle,
  encodeBase64,
  encodeBundle,
  entriesPath,
  HASH_BYTES,
  integrate,
  leafHash,
  openNote,
  parseCheckpoint,
  rootHash,
  signNote,
  toHex,
  type Checkpoint,
  type NoteSigner,
  type TileAddress,
} from "@tessellog/core";
import { verifySubtreeConsistency } from "@tessellog/core/experimental";
import { equalBytes, parseTilePath, rootFromTiles, TILE_WIDTH_BIGINT } from "@tessellog/core/internal";
import { byteReader, type ByteReader } from "./byte-reader.js";
import { checkSubmission, type WitnessedLog } from "./checkpoint-submission.js";
import type { MirrorStore } from "./mirror-store.js";
import { maxBigint, minBigint, packageBounds } from "./packages.js";
import { decodeUtf8, MAX_PROOF_HASHES } from "./request.js";
import { guarded, readCappedBody, respond } from "./responses.js";
import { signatureLines } from "./signature-lines.js";
import { createTickets, type Tickets } from "./tickets.js";

export type MirroredLog = WitnessedLog;

export type MirrorOptions = {
  readonly cosigners: readonly NoteSigner[];
  readonly logs: readonly MirroredLog[];
  readonly store: MirrorStore;
  readonly onError?: (error: unknown) => void;
  readonly maxRequestBytes?: number;
};

export type Mirror = {
  readonly handle: (request: Request) => Promise<Response>;
};

type LoggedCheckpoint = {
  readonly checkpoint: Checkpoint;
  readonly text: string;
  readonly logSigned: string;
};

type StoredCheckpoint = LoggedCheckpoint & {
  readonly size: bigint;
  readonly rootHash: Uint8Array;
  readonly note: Uint8Array;
};

type Header = {
  readonly origin: string;
  readonly uploadStart: bigint;
  readonly uploadEnd: bigint;
  readonly ticket: Uint8Array;
};

type EntryPackage = {
  readonly entries: readonly Uint8Array[];
  readonly proof: readonly Uint8Array[];
};

type Context = MirrorOptions & {
  readonly nextEntries: Map<string, bigint>;
  readonly originsByHash: Promise<ReadonlyMap<string, MirroredLog>>;
  readonly tickets: Tickets;
};

const MAX_EXCESS_ENTRIES = 8n * TILE_WIDTH_BIGINT;
const MIRROR_INFO = "text/x.tlog.mirror-info";
const TRUNCATED = "missing or truncated request body";
const MALFORMED_HEADER = "malformed add-entries request";

const readUint = async (reader: ByteReader, bytes: number): Promise<bigint | undefined> =>
  (await reader.read(bytes))?.reduce((value, byte) => (value << 8n) | BigInt(byte), 0n);

const openLogged = async (note: Uint8Array, log: MirroredLog): Promise<StoredCheckpoint> => {
  const opened = await openNote({ message: note, verifiers: log.verifiers });
  if (!opened.ok) {
    throw new Error(`a stored checkpoint of ${log.origin} does not open: ${opened.error}`);
  }
  const checkpoint = parseCheckpoint(opened.value.text);
  if (!checkpoint.ok) {
    throw new Error(`a stored checkpoint of ${log.origin} does not parse: ${checkpoint.error}`);
  }
  return {
    checkpoint: checkpoint.value,
    text: opened.value.text,
    logSigned: `${opened.value.text}\n${signatureLines(opened.value.verifiedSignatures)}`,
    size: checkpoint.value.size,
    rootHash: checkpoint.value.rootHash,
    note,
  };
};

const readStored = async (note: Uint8Array | undefined, log: MirroredLog): Promise<StoredCheckpoint | undefined> =>
  note === undefined ? undefined : openLogged(note, log);

const requiredTile =
  (store: MirrorStore, origin: string) =>
  async (address: TileAddress): Promise<Uint8Array> => {
    const tile = await store.readTile(origin, address);
    if (tile === undefined) {
      throw new Error(`the mirror of ${origin} is missing tile ${JSON.stringify({ ...address, index: String(address.index) })}`);
    }
    return tile;
  };

const nextEntryOf = ({ nextEntries }: Context, origin: string, mirrorSize: bigint): bigint =>
  maxBigint(nextEntries.get(origin) ?? 0n, mirrorSize);

const advanceNextEntry = ({ nextEntries }: Context, origin: string, end: bigint): void => {
  nextEntries.set(origin, maxBigint(nextEntries.get(origin) ?? 0n, end));
};

const info = async (
  status: number,
  { tickets }: Context,
  log: MirroredLog,
  checkpoint: StoredCheckpoint,
  nextEntry: bigint,
): Promise<Response> =>
  respond(status, `${checkpoint.size}\n${nextEntry}\n${encodeBase64(await tickets.issue(log.origin, checkpoint.note))}\n`, MIRROR_INFO);

const readHeader = async (reader: ByteReader): Promise<Header | undefined> => {
  const originLength = await readUint(reader, 1);
  const origin = originLength === undefined || originLength === 0n ? undefined : decodeUtf8(await reader.read(Number(originLength)));
  const uploadStart = await readUint(reader, 8);
  const uploadEnd = await readUint(reader, 8);
  const ticketLength = await readUint(reader, 2);
  const ticket = ticketLength === undefined ? undefined : await reader.read(Number(ticketLength));
  return origin === undefined || uploadStart === undefined || uploadEnd === undefined || ticket === undefined
    ? undefined
    : { origin, uploadStart, uploadEnd, ticket };
};

const readEntries = (reader: ByteReader, count: number): Promise<readonly Uint8Array[] | undefined> =>
  Array.from({ length: count }).reduce<Promise<readonly Uint8Array[] | undefined>>(async (previous) => {
    const entries = await previous;
    const length = entries === undefined ? undefined : await readUint(reader, 2);
    const entry = length === undefined ? undefined : await reader.read(Number(length));
    return entries === undefined || entry === undefined ? undefined : [...entries, entry];
  }, Promise.resolve([]));

const readPackage = async (reader: ByteReader, count: number): Promise<EntryPackage | "truncated" | "too many hashes"> => {
  const entries = await readEntries(reader, count);
  const hashCount = entries === undefined ? undefined : await readUint(reader, 1);
  if (hashCount !== undefined && hashCount > MAX_PROOF_HASHES) {
    return "too many hashes";
  }
  const hashes = hashCount === undefined ? undefined : await reader.read(Number(hashCount) * HASH_BYTES);
  return entries === undefined || hashes === undefined
    ? "truncated"
    : { entries, proof: Array.from({ length: Number(hashCount) }, (_, i) => hashes.slice(i * HASH_BYTES, (i + 1) * HASH_BYTES)) };
};

const storedEntries = async (store: MirrorStore, origin: string, tileStart: bigint, count: bigint, nextEntry: bigint) => {
  const address = { index: tileStart / TILE_WIDTH_BIGINT, width: Number(minBigint(nextEntry - tileStart, TILE_WIDTH_BIGINT)) };
  const bundle = await store.readEntryBundle(origin, address);
  const decoded = bundle === undefined ? undefined : decodeBundle(bundle);
  if (decoded === undefined || !decoded.ok) {
    throw new Error(`the mirror of ${origin} has no readable ${entriesPath(address)}`);
  }
  return decoded.value.slice(0, Number(count));
};

const writeBundleAndTiles = async (
  store: MirrorStore,
  origin: string,
  tileStart: bigint,
  entries: readonly Uint8Array[],
  leafHashes: readonly Uint8Array[],
): Promise<void> => {
  await store.writeEntryBundle(origin, { index: tileStart / TILE_WIDTH_BIGINT, width: entries.length }, encodeBundle(entries));
  const { tiles } = await integrate({ fromSize: tileStart, leafHashes, readTile: requiredTile(store, origin) });
  await Promise.all(tiles.map((tile) => store.writeTile(origin, tile, tile.hashes)));
};

type Upload = {
  readonly context: Context;
  readonly log: MirroredLog;
  readonly header: Header;
  readonly target: StoredCheckpoint;
  readonly pending: StoredCheckpoint;
  readonly mirrorSize: bigint;
};

const storePackage = async (
  { context, log, target, mirrorSize }: Upload,
  { entries, proof }: EntryPackage,
  tileStart: bigint,
  start: bigint,
  end: bigint,
): Promise<string | undefined> => {
  const { store } = context;
  const leading =
    start > tileStart ? await storedEntries(store, log.origin, tileStart, start - tileStart, nextEntryOf(context, log.origin, mirrorSize)) : [];
  const all = [...leading, ...entries];
  const leafHashes = all.map(leafHash);
  const verified = verifySubtreeConsistency({
    start: tileStart,
    end,
    subtreeHash: rootHash(leafHashes),
    treeSize: target.size,
    rootHash: target.rootHash,
    proof,
  });
  if (!verified.ok) {
    return verified.error;
  }
  await writeBundleAndTiles(store, log.origin, tileStart, all, leafHashes);
  advanceNextEntry(context, log.origin, end);
  return undefined;
};

const progress = (upload: Upload, status: number): Promise<Response> => {
  const nextEntry = nextEntryOf(upload.context, upload.log.origin, upload.mirrorSize);
  return info(status, upload.context, upload.log, nextEntry <= upload.target.size ? upload.target : upload.pending, nextEntry);
};

const storePackages = async (upload: Upload, reader: ByteReader): Promise<Response | undefined> => {
  for (const { tileStart, start, end } of packageBounds(upload.header.uploadStart, upload.header.uploadEnd)) {
    const read = await readPackage(reader, Number(end - start));
    if (read === "too many hashes") {
      return respond(400, `an entry package carries at most ${MAX_PROOF_HASHES} proof hashes`);
    }
    if (read === "truncated") {
      return start === upload.header.uploadStart ? respond(400, TRUNCATED) : progress(upload, 202);
    }
    const problem = await storePackage(upload, read, tileStart, start, end);
    if (problem !== undefined) {
      return respond(422, problem);
    }
  }
  return undefined;
};

const publish = async (upload: Upload, served: Uint8Array, cosignatures: string): Promise<Response> => {
  const { store } = upload.context;
  const current = await store.readCheckpoint(upload.log.origin);
  const stored = await readStored(current, upload.log);
  if (stored !== undefined && upload.target.size < stored.size) {
    const newest = stored.size > upload.pending.size ? stored : upload.pending;
    return info(409, upload.context, upload.log, newest, nextEntryOf(upload.context, upload.log.origin, stored.size));
  }
  return (await store.replaceCheckpoint(upload.log.origin, served, current))
    ? respond(200, cosignatures)
    : publish(upload, served, cosignatures);
};

const ensureCut = async ({ context, log, target, mirrorSize }: Upload): Promise<void> => {
  const cutWidth = target.size % TILE_WIDTH_BIGINT;
  if (cutWidth === 0n) {
    return;
  }
  const cutStart = target.size - cutWidth;
  const entries = await storedEntries(context.store, log.origin, cutStart, cutWidth, nextEntryOf(context, log.origin, mirrorSize));
  await writeBundleAndTiles(context.store, log.origin, cutStart, entries, entries.map(leafHash));
};

const commit = async (upload: Upload): Promise<Response> => {
  const { context, log, target } = upload;
  await ensureCut(upload);
  const root = await rootFromTiles({ treeSize: target.size, readTile: requiredTile(context.store, log.origin) });
  if (!equalBytes(root, target.rootHash)) {
    throw new Error(`the mirror's tiles of ${log.origin} do not reproduce the root of checkpoint ${target.size}`);
  }
  const signed = await signNote({ text: target.text, signers: context.cosigners });
  if (!signed.ok) {
    throw new Error(`cannot cosign: ${signed.error}`);
  }
  const cosignatures = signed.value.slice(target.text.length + 1);
  return publish(upload, new TextEncoder().encode(`${target.logSigned}${cosignatures}`), cosignatures);
};

const targetOf = async (
  { tickets }: Context,
  log: MirroredLog,
  { uploadEnd, ticket }: Header,
  known: readonly (StoredCheckpoint | undefined)[],
): Promise<StoredCheckpoint | undefined> => {
  const found = known.find((candidate) => candidate?.size === uploadEnd);
  if (found !== undefined || ticket.length === 0) {
    return found;
  }
  const redeemed = await readStored(await tickets.redeem(log.origin, ticket), log);
  return redeemed?.size === uploadEnd ? redeemed : undefined;
};

const decodedBody = (request: Request): ReadableStream<Uint8Array> | null | undefined => {
  const encoding = request.headers.get("content-encoding");
  if (encoding === null || encoding === "identity") {
    return request.body;
  }
  return encoding === "gzip" ? request.body?.pipeThrough(new DecompressionStream("gzip")) ?? null : undefined;
};

const uploadEntries = async (context: Context, request: Request): Promise<Response> => {
  if (request.headers.get("content-type") !== "application/octet-stream") {
    return respond(415, "add-entries requires application/octet-stream");
  }
  const body = decodedBody(request);
  if (body === undefined) {
    return respond(415, "add-entries accepts gzip or no content encoding");
  }
  const reader = byteReader(body);
  const header = await readHeader(reader);
  if (header === undefined) {
    return respond(400, MALFORMED_HEADER);
  }
  if (header.uploadEnd < header.uploadStart) {
    return respond(400, "upload end is before upload start");
  }
  const log = context.logs.find(({ origin }) => origin === header.origin);
  if (log === undefined) {
    return respond(404, `unknown log ${header.origin}`);
  }
  const pending = await readStored(await context.store.readPending(log.origin), log);
  if (pending === undefined) {
    return respond(422, `no pending checkpoint for ${log.origin}`);
  }
  const mirrored = await readStored(await context.store.readCheckpoint(log.origin), log);
  const mirrorSize = mirrored?.size ?? 0n;
  const nextEntry = nextEntryOf(context, log.origin, mirrorSize);
  const target = await targetOf(context, log, header, [pending, mirrored]);
  if (header.uploadEnd < mirrorSize || target === undefined) {
    return info(409, context, log, pending, nextEntry);
  }
  if (header.uploadStart > nextEntry || minBigint(header.uploadEnd, nextEntry) - header.uploadStart > MAX_EXCESS_ENTRIES) {
    return info(409, context, log, nextEntry <= header.uploadEnd ? target : pending, nextEntry);
  }
  const upload = { context, log, header, target, pending, mirrorSize };
  return (await storePackages(upload, reader)) ?? commit(upload);
};

const addEntries = async (context: Context, request: Request): Promise<Response> => {
  const response = await uploadEntries(context, request);
  response.headers.set("accept-encoding", "gzip");
  return response;
};

const updatePending = async (context: Context, body: Uint8Array): Promise<Response> => {
  const submission = await checkSubmission(context.logs, body, async (log) => readStored(await context.store.readPending(log.origin), log));
  if (submission instanceof Response) {
    return submission;
  }
  const { log, note, previous } = submission;
  return (await context.store.replacePending(log.origin, note, previous?.note)) ? respond(200, "") : updatePending(context, body);
};

const addCheckpoint = async (context: Context, request: Request): Promise<Response> => {
  const body = await readCappedBody(request, context.maxRequestBytes);
  return body instanceof Response ? body : updatePending(context, body);
};

const READ_PATH = /\/([0-9a-f]{64})\/(checkpoint|tile\/.+)$/;

const readResource = async ({ store }: Context, origin: string, resource: string): Promise<Uint8Array | undefined> => {
  if (resource === "checkpoint") {
    return store.readCheckpoint(origin);
  }
  const address = parseTilePath(resource);
  if (address === undefined) {
    return undefined;
  }
  return address.kind === "entries" ? store.readEntryBundle(origin, address) : store.readTile(origin, address);
};

const serve = async (context: Context, [, hash = "", resource = ""]: RegExpExecArray, method: string): Promise<Response> => {
  const log = (await context.originsByHash).get(hash);
  const body = log === undefined ? undefined : await readResource(context, log.origin, resource);
  if (body === undefined) {
    return respond(404, "not found");
  }
  const contentType = resource === "checkpoint" ? "text/plain; charset=utf-8" : "application/octet-stream";
  return new Response(method === "HEAD" ? null : Uint8Array.from(body), {
    headers: { "content-type": contentType, "content-length": String(body.length), "access-control-allow-origin": "*" },
  });
};

const SUBMISSIONS = new Map([
  ["/add-checkpoint", addCheckpoint],
  ["/add-entries", addEntries],
]);

const route = async (context: Context, request: Request): Promise<Response> => {
  const path = new URL(request.url).pathname;
  const [name, submission] = [...SUBMISSIONS].find(([suffix]) => path.endsWith(suffix)) ?? [];
  if (name !== undefined && submission !== undefined) {
    return request.method === "POST" ? submission(context, request) : respond(405, `${name.slice(1)} requires POST`);
  }
  const read = READ_PATH.exec(path);
  if (read === null) {
    return respond(404, "not found");
  }
  return request.method === "GET" || request.method === "HEAD" ? serve(context, read, request.method) : respond(405, "reads require GET");
};

const sha256Hex = async (text: string): Promise<string> =>
  toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));

export const createMirror = (options: MirrorOptions): Mirror => {
  const context: Context = {
    ...options,
    nextEntries: new Map(),
    originsByHash: Promise.all(
      options.logs.map(async (log): Promise<[string, MirroredLog]> => [await sha256Hex(log.origin), log]),
    ).then((pairs) => new Map(pairs)),
    tickets: createTickets(),
  };
  return { handle: guarded((request) => route(context, request), options.onError) };
};
