import {
  consistencyProof,
  generateCosignerKey,
  leafHash,
  parseCosignerKey,
  parseCosignerVerifierKey,
  subtreeConsistencyProof,
  type NoteSigner,
  type NoteVerifier,
} from "@tessellog/core";
import { createHash } from "node:crypto";
import { createMemoryMirrorStore, createMirror, type Mirror, type MirrorStore, type MirrorSubmission } from "../../src/index.js";
import { addCheckpointBody, logVerifier, ORIGIN, signedCheckpoint, WITNESS_TIME } from "./log.js";

export const MIRROR_URL = "https://mirror.example";

const MIRROR_SEED = Uint8Array.from({ length: 32 }, (_, i) => 100 + i);

const required = <T>(result: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

const mirrorKeys = () => required(generateCosignerKey({ name: "mirror.example/m1", algorithm: "ed25519", seed: MIRROR_SEED }));

export const mirrorCosigner = (): NoteSigner => required(parseCosignerKey(mirrorKeys().signerKey, { clock: () => WITNESS_TIME }));

export const mirrorVerifier = (): NoteVerifier => required(parseCosignerVerifierKey(mirrorKeys().verifierKey));

export const ORIGIN_HASH = createHash("sha256").update(ORIGIN).digest("hex");

const concatBytes = (...parts: readonly Uint8Array[]): Uint8Array => Uint8Array.from(Buffer.concat(parts));

export const mirrorWith = ({ store = createMemoryMirrorStore(), logs = [ORIGIN] }: { readonly store?: MirrorStore; readonly logs?: readonly string[] }): Mirror =>
  createMirror({
    cosigners: [mirrorCosigner()],
    logs: logs.map((origin) => ({ origin, verifiers: [logVerifier()] })),
    store,
  });

export const newMirror = (store: MirrorStore = createMemoryMirrorStore()): Mirror => mirrorWith({ store });

export const entry = (index: number): Uint8Array => new TextEncoder().encode(`leaf ${index}`);

const leafHashes = (count: number): readonly Uint8Array[] => Array.from({ length: count }, (_, i) => leafHash(entry(i)));

const uint = (value: bigint | number, bytes: number): Uint8Array =>
  Uint8Array.from({ length: bytes }, (_, i) => Number((BigInt(value) >> BigInt(8 * (bytes - 1 - i))) & 0xffn));

export type PackageBounds = { readonly tileStart: number; readonly start: number; readonly end: number };

export const packagesFor = (uploadStart: number, uploadEnd: number): readonly PackageBounds[] => {
  if (uploadStart === uploadEnd) {
    return [];
  }
  const roundedStart = uploadStart - (uploadStart % 256);
  const roundedEnd = Math.ceil(uploadEnd / 256) * 256;
  return Array.from({ length: (roundedEnd - roundedStart) / 256 }, (_, i) => ({
    tileStart: roundedStart + i * 256,
    start: Math.max(uploadStart, roundedStart + i * 256),
    end: Math.min(uploadEnd, roundedStart + (i + 1) * 256),
  }));
};

export const encodePackage = (
  { tileStart, start, end }: PackageBounds,
  uploadEnd: number,
  proof: readonly Uint8Array[] = subtreeConsistencyProof({ leafHashes: leafHashes(uploadEnd), start: BigInt(tileStart), end: BigInt(end) }),
  entries: readonly Uint8Array[] = Array.from({ length: end - start }, (_, i) => entry(start + i)),
): Uint8Array =>
  concatBytes(...entries.flatMap((bytes) => [uint(bytes.length, 2), bytes]), uint(proof.length, 1), ...proof);

export type Upload = {
  readonly start: number;
  readonly end: number;
  readonly origin?: string;
  readonly ticket?: Uint8Array;
  readonly packages?: readonly Uint8Array[];
};

export const addEntriesHeader = ({ start, end, origin = ORIGIN, ticket = new Uint8Array() }: Upload): Uint8Array => {
  const originBytes = new TextEncoder().encode(origin);
  return concatBytes(uint(originBytes.length, 1), originBytes, uint(start, 8), uint(end, 8), uint(ticket.length, 2), ticket);
};

export const addEntriesBody = (upload: Upload): Uint8Array =>
  concatBytes(
    addEntriesHeader(upload),
    ...(upload.packages ?? packagesFor(upload.start, upload.end).map((bounds) => encodePackage(bounds, upload.end))),
  );

export const addEntries = (mirror: Mirror, body: Uint8Array, contentType = "application/octet-stream"): Promise<Response> =>
  mirror.handle(
    new Request(`${MIRROR_URL}/add-entries`, { method: "POST", body: Uint8Array.from(body), headers: { "content-type": contentType } }),
  );

export const addPending = async (mirror: Mirror, oldSize: number, size: number, origin = ORIGIN): Promise<Response> =>
  mirror.handle(new Request(`${MIRROR_URL}/add-checkpoint`, { method: "POST", body: await addCheckpointBody(oldSize, { size, origin }) }));

export const read = (mirror: Mirror, path: string): Promise<Response> => mirror.handle(new Request(`${MIRROR_URL}/${ORIGIN_HASH}/${path}`));

export const mirrorInfo = (pending: number, next: number, ticket = ""): string => `${pending}\n${next}\n${ticket}\n`;

export type EntryRead = { readonly start: bigint; readonly end: bigint };

export const mirrorSubmission = async (size: number, reads: EntryRead[] = []): Promise<MirrorSubmission> => {
  const hashes = leafHashes(size);
  return {
    checkpoint: await signedCheckpoint({ size }),
    size: BigInt(size),
    proof: async (oldSize) => consistencyProof({ leafHashes: hashes, oldSize }),
    subtreeProof: async (start, end) => subtreeConsistencyProof({ leafHashes: hashes, start, end }),
    entries: async (start, end) => {
      reads.push({ start, end });
      return Array.from({ length: Number(end - start) }, (_, i) => entry(Number(start) + i));
    },
  };
};

export const mirrorFetch =
  (mirror: Mirror): typeof fetch =>
  async (input, init) =>
    mirror.handle(new Request(input, init));
