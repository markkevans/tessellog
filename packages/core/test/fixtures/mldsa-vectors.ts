import { readFileSync } from "node:fs";
import { z } from "zod";

const Cosigner = z.object({
  name: z.string(),
  seed: z.string().transform((text) => Uint8Array.from(Buffer.from(text, "base64"))),
  signerKey: z.string(),
  verifierKey: z.string(),
});

export const mldsaVectors = z
  .object({
    cosigners: z.tuple([Cosigner, Cosigner]),
    checkpoint: z.string(),
    cosignedNote: z.string(),
    checkpointWithExtension: z.string(),
    cosignedNoteWithExtension: z.string(),
  })
  .parse(JSON.parse(readFileSync(new URL("../vectors/mldsa-cosignatures/vectors.json", import.meta.url), "utf8")));
