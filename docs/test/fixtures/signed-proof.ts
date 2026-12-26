import { readFileSync } from "node:fs";
import { z } from "zod";

const SignedProof = z.object({
  entries: z.array(z.string().transform((value) => new TextEncoder().encode(value))),
  index: z.number().int().nonnegative(),
  leafHash: z.string().transform((text) => Buffer.from(text, "base64").toString("hex")),
  logVerifierKey: z.string(),
  proof: z.string().transform((value) => new TextEncoder().encode(value)),
});

const vectors = z
  .object({ signed: SignedProof })
  .parse(JSON.parse(readFileSync(new URL("../../../packages/core/test/vectors/tlog-proof/vectors.json", import.meta.url), "utf8")));

export const signedProof = vectors.signed;

export const entryOf = (index: number): Uint8Array => {
  const entry = signedProof.entries[index];
  if (entry === undefined) {
    throw new Error(`the vector has no entry ${index}`);
  }
  return entry;
};

export const POLICY_WITNESS_KEYS = {
  x1: "x1.example/w+404eb6e7+BI7UVG0PQqXiEvOtLy09HbMUsqo7VtvTPnfoEgtBSviu",
  x2: "x2.example/w+90907b95+BLb7bX7QEsuSvDvPRllwc570aI9mWY56PhlvllhA0LDG",
  y1: "y1.example/w+7b81049f+BGmJtH/FeYMFpaxnSh2R8iIAxZ5PvQXUW+BrJj6e6x3P",
} as const;
