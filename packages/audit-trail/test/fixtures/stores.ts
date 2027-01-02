import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryObjectStore } from "@tessellog/driver-object-store";
import { createMemoryEvidenceStore, createObjectEvidenceStore, type EvidenceStore } from "../../src/index.js";
import { createFileEvidenceStore } from "../../src/node.js";

export const aPending = (sequence: number) => ({ sequence, record: `{"n":${sequence}}`, salt: "c2FsdA==", attestation: "signed\n" });
export const anEvent = (sequence: number) => ({ ...aPending(sequence), index: BigInt(sequence) });

export const withRoot = async <T>(use: (root: string) => Promise<T>): Promise<T> => {
  const root = await mkdtemp(join(tmpdir(), "tessellog-evidence-"));
  try {
    return await use(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
};

export const stores: readonly [string, (use: (store: EvidenceStore) => Promise<void>) => Promise<void>][] = [
  ["memory", (use) => use(createMemoryEvidenceStore())],
  ["object", async (use) => use(await createObjectEvidenceStore({ objects: createMemoryObjectStore(), prefix: "evidence/" }))],
  ["file", (use) => withRoot(async (root) => use(await createFileEvidenceStore({ root })))],
];
