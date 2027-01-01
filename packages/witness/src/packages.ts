import { TILE_WIDTH_BIGINT } from "@tessellog/core/internal";

export type PackageBounds = { readonly tileStart: bigint; readonly start: bigint; readonly end: bigint };

export const minBigint = (a: bigint, b: bigint): bigint => (a < b ? a : b);
export const maxBigint = (a: bigint, b: bigint): bigint => (a > b ? a : b);

const roundedDown = (index: bigint): bigint => index - (index % TILE_WIDTH_BIGINT);

const boundsOf = (uploadStart: bigint, uploadEnd: bigint, tileStart: bigint): PackageBounds => ({
  tileStart,
  start: maxBigint(uploadStart, tileStart),
  end: minBigint(uploadEnd, tileStart + TILE_WIDTH_BIGINT),
});

export const packageBounds = function* (uploadStart: bigint, uploadEnd: bigint): Generator<PackageBounds> {
  if (uploadStart === uploadEnd) {
    return;
  }
  for (let tileStart = roundedDown(uploadStart); tileStart < uploadEnd; tileStart += TILE_WIDTH_BIGINT) {
    yield boundsOf(uploadStart, uploadEnd, tileStart);
  }
};

export const firstPackageBounds = (uploadStart: bigint, uploadEnd: bigint, limit: number): readonly PackageBounds[] => {
  const tileStart = roundedDown(uploadStart);
  const count = uploadStart === uploadEnd ? 0n : (uploadEnd - tileStart + TILE_WIDTH_BIGINT - 1n) / TILE_WIDTH_BIGINT;
  return Array.from({ length: Number(minBigint(count, BigInt(limit))) }, (_, i) =>
    boundsOf(uploadStart, uploadEnd, tileStart + BigInt(i) * TILE_WIDTH_BIGINT),
  );
};
