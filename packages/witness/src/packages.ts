import { TILE_WIDTH_BIGINT } from "@tessellog/core";

export type PackageBounds = { readonly tileStart: bigint; readonly start: bigint; readonly end: bigint };

export const minBigint = (a: bigint, b: bigint): bigint => (a < b ? a : b);
export const maxBigint = (a: bigint, b: bigint): bigint => (a > b ? a : b);

export const packageBounds = (uploadStart: bigint, uploadEnd: bigint): readonly PackageBounds[] => {
  if (uploadStart === uploadEnd) {
    return [];
  }
  const roundedStart = uploadStart - (uploadStart % TILE_WIDTH_BIGINT);
  const count = (uploadEnd - roundedStart + TILE_WIDTH_BIGINT - 1n) / TILE_WIDTH_BIGINT;
  return Array.from({ length: Number(count) }, (_, i) => {
    const tileStart = roundedStart + BigInt(i) * TILE_WIDTH_BIGINT;
    return { tileStart, start: maxBigint(uploadStart, tileStart), end: minBigint(uploadEnd, tileStart + TILE_WIDTH_BIGINT) };
  });
};
