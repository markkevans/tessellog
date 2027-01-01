import { formatTlogProof, parseTlogProof } from "@tessellog/core/experimental";
import { fail, sameBytes } from "./fixtures.js";

export const fuzz = (data: Buffer): void => {
  const bytes = Uint8Array.from(data);
  const parsed = parseTlogProof(bytes);
  if (parsed.ok && !sameBytes(formatTlogProof(parsed.value), bytes)) {
    fail("a parsed tlog proof does not format back to its bytes");
  }
};
