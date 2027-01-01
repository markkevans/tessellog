import {
  consistencyProof,
  formatCheckpoint,
  generateCosignerKey,
  generateNoteKey,
  leafHash,
  openNote,
  parseCosignerKey,
  parseCosignerVerifierKey,
  rootHash,
  signerFromKey,
  signNote,
  verifierFromKey,
} from "@tessellog/core";
import { subtreeConsistencyProof } from "@tessellog/core/experimental";
import {
  createMemoryMirrorStore,
  createMirror,
  createMirrorClient,
  type MirrorSubmission,
} from "@tessellog/witness/experimental";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { serveNode } from "../src/node.js";

const unwrap = <T>(result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string }): T => {
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

const ORIGIN = "example.com/log";
const SIZE = 300;

const uint = (value: number, bytes: number): Buffer => Buffer.from(Array.from({ length: bytes }, (_, i) => Math.floor(value / 256 ** (bytes - 1 - i)) % 256));

const chunked = (bytes: Buffer, size: number): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start: (controller) => {
      Array.from({ length: Math.ceil(bytes.length / size) }, (_, i) => controller.enqueue(Uint8Array.from(bytes.subarray(i * size, (i + 1) * size))));
      controller.close();
    },
  });

describe("a mirror served by serveNode", () => {
  it("takes a streamed upload in small chunks and serves the cosigned checkpoint", async () => {
    const logKeys = unwrap(generateNoteKey({ name: ORIGIN }));
    const mirrorKeys = unwrap(generateCosignerKey({ name: "mirror.example", algorithm: "ed25519" }));
    const entries = Array.from({ length: SIZE }, (_, i) => Buffer.from(`entry ${i}`));
    const leaves = entries.map((entry) => leafHash(entry));
    const checkpoint = unwrap(
      await signNote({
        text: formatCheckpoint({ origin: ORIGIN, size: BigInt(SIZE), rootHash: rootHash(leaves), extensions: [] }),
        signers: [signerFromKey(logKeys.signerKey)],
      }),
    );
    const packages = [
      [0, 256],
      [256, SIZE],
    ].map(([start = 0, end = 0]) => {
      const proof = subtreeConsistencyProof({ leafHashes: leaves, start: BigInt(start), end: BigInt(end) });
      return Buffer.concat([...entries.slice(start, end).flatMap((entry) => [uint(entry.length, 2), entry]), uint(proof.length, 1), ...proof]);
    });
    const body = Buffer.concat([uint(ORIGIN.length, 1), Buffer.from(ORIGIN), uint(0, 8), uint(SIZE, 8), uint(0, 2), ...packages]);
    const mirror = createMirror({
      cosigners: [unwrap(parseCosignerKey(mirrorKeys.signerKey))],
      logs: [{ origin: ORIGIN, verifiers: [verifierFromKey(logKeys.verifierKey)] }],
      store: createMemoryMirrorStore(),
    });
    const server = await serveNode({ handler: mirror.handle, port: 0, host: "127.0.0.1", onError: () => undefined });
    try {
      const pending = await fetch(new URL("add-checkpoint", server.url), { method: "POST", body: `old 0\n\n${checkpoint}` });
      const streamed = { method: "POST", body: chunked(body, 7), headers: { "content-type": "application/octet-stream" }, duplex: "half" };
      const uploaded = await fetch(new URL("add-entries", server.url), streamed);
      expect([pending.status, uploaded.status]).toEqual([200, 200]);
      await uploaded.text();
      const served = await fetch(new URL(`${createHash("sha256").update(ORIGIN).digest("hex")}/checkpoint`, server.url));
      const opened = await openNote({
        message: new Uint8Array(await served.arrayBuffer()),
        verifiers: [verifierFromKey(logKeys.verifierKey), unwrap(parseCosignerVerifierKey(mirrorKeys.verifierKey))],
      });
      expect(opened.ok && opened.value.verifiedSignatures.map(({ name }) => name)).toEqual([ORIGIN, "mirror.example"]);
    } finally {
      await server.close();
    }
  });

  it("takes a log from mirror clients, including one that starts too far back and must resume", async () => {
    const logKeys = unwrap(generateNoteKey({ name: ORIGIN }));
    const mirrorKeys = unwrap(generateCosignerKey({ name: "mirror.example", algorithm: "ed25519" }));
    const entries = Array.from({ length: 2200 }, (_, i) => Buffer.from(`entry ${i}`));
    const submission = async (size: number): Promise<MirrorSubmission> => {
      const leaves = entries.slice(0, size).map((entry) => leafHash(entry));
      return {
        checkpoint: unwrap(
          await signNote({
            text: formatCheckpoint({ origin: ORIGIN, size: BigInt(size), rootHash: rootHash(leaves), extensions: [] }),
            signers: [signerFromKey(logKeys.signerKey)],
          }),
        ),
        size: BigInt(size),
        proof: async (oldSize) => consistencyProof({ leafHashes: leaves, oldSize }),
        subtreeProof: async (start, end) => subtreeConsistencyProof({ leafHashes: leaves, start, end }),
        entries: async (start, end) => entries.slice(Number(start), Number(end)),
      };
    };
    const mirror = createMirror({
      cosigners: [unwrap(parseCosignerKey(mirrorKeys.signerKey))],
      logs: [{ origin: ORIGIN, verifiers: [verifierFromKey(logKeys.verifierKey)] }],
      store: createMemoryMirrorStore(),
    });
    const server = await serveNode({ handler: mirror.handle, port: 0, host: "127.0.0.1", onError: () => undefined });
    try {
      const client = () => createMirrorClient({ url: server.url, verifier: unwrap(parseCosignerVerifierKey(mirrorKeys.verifierKey)) });
      const first = await client().mirror(await submission(2100));
      const second = await client().mirror(await submission(2200));
      expect([first.ok, second.ok]).toEqual([true, true]);
      const served = await fetch(new URL(`${createHash("sha256").update(ORIGIN).digest("hex")}/checkpoint`, server.url));
      expect(await served.text()).toMatch(new RegExp(`^${ORIGIN}\\n2200\\n`));
    } finally {
      await server.close();
    }
  });
});
