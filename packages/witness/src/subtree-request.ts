import type { Result } from "@tessellog/core";
import { decodeHash, decodeUtf8, MAX_PROOF_HASHES, SEPARATOR } from "./request.js";

const RANGE_LINE = /^subtree (0|[1-9][0-9]*) (0|[1-9][0-9]*)$/;
const MALFORMED = "malformed subtree request";

export type SignSubtreeRequest = {
  readonly start: bigint;
  readonly end: bigint;
  readonly hash: Uint8Array;
  readonly proof: readonly Uint8Array[];
  readonly checkpoint: Uint8Array;
};

export const parseSignSubtree = (body: Uint8Array): Result<SignSubtreeRequest> => {
  const text = decodeUtf8(body);
  const split = text?.indexOf(SEPARATOR) ?? -1;
  if (text === undefined || split < 0) {
    return { ok: false, error: MALFORMED };
  }
  const [rangeLine = "", hashLine = "", ...proofLines] = text.slice(0, split).split("\n");
  const [, start, end] = RANGE_LINE.exec(rangeLine) ?? [];
  const hash = decodeHash(hashLine);
  const proof = proofLines.map(decodeHash).filter((line): line is Uint8Array => line !== undefined);
  if (start === undefined || end === undefined || hash === undefined || proofLines.length > MAX_PROOF_HASHES || proof.length < proofLines.length) {
    return { ok: false, error: MALFORMED };
  }
  return {
    ok: true,
    value: {
      start: BigInt(start),
      end: BigInt(end),
      hash,
      proof,
      checkpoint: new TextEncoder().encode(text.slice(split + SEPARATOR.length)),
    },
  };
};
