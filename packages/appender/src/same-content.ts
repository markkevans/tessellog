import { toHex } from "@tessellog/core";

export const sameContent = (a: Uint8Array | undefined, b: Uint8Array | undefined): boolean =>
  a === undefined || b === undefined ? a === b : toHex(a) === toHex(b);
