import { readFileSync } from "node:fs";
import { z } from "zod";

const base64Bytes = z.string().transform((text) => Uint8Array.from(Buffer.from(text, "base64")));
const text = z.string().transform((value) => new TextEncoder().encode(value));

const MarshalCase = z.object({
  name: z.string(),
  index: z.number().int().nonnegative(),
  hashes: z.array(base64Bytes),
  checkpoint: text,
  extra: base64Bytes,
  want: z.string(),
});

const RejectedCase = z.object({
  name: z.string(),
  input: text,
  goError: z.string(),
});

const AcceptedCase = z.object({
  name: z.string(),
  input: text,
  index: z.string().transform(BigInt),
  hashes: z.number().int().nonnegative(),
  extra: base64Bytes.optional(),
  checkpoint: text,
});

const SignedProof = z.object({
  logSignerKey: z.string(),
  logVerifierKey: z.string(),
  entries: z.array(text),
  index: z.number().int().nonnegative(),
  leafHash: base64Bytes,
  proof: text,
});

const raw = z
  .object({ marshal: z.array(MarshalCase), parse: z.array(z.record(z.string(), z.unknown())), signed: SignedProof })
  .parse(JSON.parse(readFileSync(new URL("../vectors/tlog-proof/vectors.json", import.meta.url), "utf8")));

export const marshalCases = raw.marshal;
export const rejectedCases = raw.parse.filter((entry) => "goError" in entry).map((entry) => RejectedCase.parse(entry));
export const acceptedCases = raw.parse.filter((entry) => !("goError" in entry)).map((entry) => AcceptedCase.parse(entry));
export const signedProof = raw.signed;
