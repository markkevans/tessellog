import type { TlogProofVerdict } from "@tessellog/core/experimental";
import type { Context } from "./context.js";
import { EXIT_CODES } from "./exit-codes.js";

export type Verdict = TlogProofVerdict["kind"];

const VERDICT_CODES = { verified: EXIT_CODES.ok, failed: EXIT_CODES.failed, incomplete: EXIT_CODES.incomplete } as const;

export const reportVerdict = (context: Context, verdict: Verdict, lines: readonly string[]): number => {
  const print = verdict === "verified" ? context.out : context.err;
  lines.forEach((line) => print(line));
  return VERDICT_CODES[verdict];
};
