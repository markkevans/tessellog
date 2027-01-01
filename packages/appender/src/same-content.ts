import { equalBytes } from "@tessellog/core/internal";

export const sameContent = (a: Uint8Array | undefined, b: Uint8Array | undefined): boolean =>
  a === undefined || b === undefined ? a === b : equalBytes(a, b);
