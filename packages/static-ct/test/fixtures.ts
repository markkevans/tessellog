import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRFC6962Signer, type NoteSigner } from "@tessellog/core";
import type { CtEntry } from "../src/index.js";

export type PrecertEntry = Extract<CtEntry, { readonly isPrecert: true }>;

const fill = (byte: number): Uint8Array => new Uint8Array(32).fill(byte);
const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

export const CERTIFICATE_ENTRY: CtEntry = {
  timestamp: 1_794_177_863_123n,
  isPrecert: false,
  certificate: utf8("certificate der bytes"),
  fingerprintsChain: [fill(0xaa), fill(0xbb)],
};

export const PRECERTIFICATE_ENTRY: PrecertEntry = {
  timestamp: 1_794_177_863_456n,
  isPrecert: true,
  certificate: utf8("tbs certificate bytes"),
  precertificate: utf8("precertificate der bytes"),
  issuerKeyHash: fill(0xcc),
  fingerprintsChain: [fill(0xdd)],
};

export const LOG_NAME = "ct.example/2026h2";

export const PRIVATE_KEY = Uint8Array.from({ length: 32 }, (_, i) => i + 7);

export const ctSigner = (): NoteSigner => {
  const signer = createRFC6962Signer({ name: LOG_NAME, privateKey: PRIVATE_KEY });
  if (!signer.ok) {
    throw new Error(signer.error);
  }
  return signer.value;
};

export const withTempDir = async (test: (root: string) => Promise<void>): Promise<void> => {
  const root = await mkdtemp(join(tmpdir(), "tessellog-static-ct-"));
  try {
    await test(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
};
