import { readFileSync } from "node:fs";
import { z } from "zod";

const hexHash = z
  .string()
  .regex(/^[0-9a-f]{64}$/)
  .transform((hex) => Uint8Array.from(Buffer.from(hex, "hex")));

const RootVectors = z.object({
  syntheticRoots: z.record(z.string(), hexHash),
  syntheticSubtrees: z.record(z.string(), hexHash),
  exampleSubtrees: z.record(z.string(), hexHash),
});

const vectors = RootVectors.parse(
  JSON.parse(readFileSync(new URL("../vectors/rfc6962-roots/roots.json", import.meta.url), "utf8")),
);

const lookup = (table: Readonly<Record<string, Uint8Array>>, key: string): Uint8Array => {
  const hash = table[key];
  if (hash === undefined) {
    throw new Error(`no recorded RFC 6962 hash for ${key}; add it to vectors/rfc6962-roots`);
  }
  return hash;
};

export const syntheticRoot = (size: number): Uint8Array => lookup(vectors.syntheticRoots, String(size));

export const syntheticSubtreeHash = (start: number, end: number): Uint8Array =>
  lookup(vectors.syntheticSubtrees, `${start},${end}`);

export const exampleSubtreeHash = (start: number, end: number): Uint8Array =>
  lookup(vectors.exampleSubtrees, `${start},${end}`);
