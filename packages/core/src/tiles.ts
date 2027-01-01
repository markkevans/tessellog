import { isUint64 } from "./uint64.js";

const GROUP_DIGITS = 3;
export const TILE_WIDTH = 256;
export const TILE_WIDTH_BIGINT = BigInt(TILE_WIDTH);
export const BITS_PER_LEVEL = 8;

export const bundleWidth = (index: bigint, size: bigint): number =>
  index < size / TILE_WIDTH_BIGINT ? TILE_WIDTH : Number(size % TILE_WIDTH_BIGINT);
const MAX_LEVEL = 63;

type IndexAddress = {
  readonly index: bigint;
  readonly width?: number;
};

export type BundleAddress = {
  readonly index: bigint;
  readonly width: number;
};

export type TileAddress = {
  readonly level: number;
  readonly index: bigint;
  readonly width: number;
};

const isIntegerInRange = (value: number, min: number, max: number): boolean =>
  Number.isInteger(value) && value >= min && value <= max;

const assertIndex = (index: bigint): void => {
  if (!isUint64(index)) {
    throw new RangeError(`tile index ${index} is outside uint64`);
  }
};

const assertWidth = (width: number): void => {
  if (!isIntegerInRange(width, 1, TILE_WIDTH)) {
    throw new RangeError(`tile width ${width} must be an integer in 1..${TILE_WIDTH}`);
  }
};

const assertLevel = (level: number): void => {
  if (!isIntegerInRange(level, 0, MAX_LEVEL)) {
    throw new RangeError(`tile level ${level} must be an integer in 0..${MAX_LEVEL}`);
  }
};

const encodeIndex = (index: bigint): string => {
  const digits = index.toString();
  const groupCount = Math.ceil(digits.length / GROUP_DIGITS);
  const padded = digits.padStart(groupCount * GROUP_DIGITS, "0");
  return Array.from({ length: groupCount }, (_, i) => {
    const group = padded.slice(i * GROUP_DIGITS, (i + 1) * GROUP_DIGITS);
    return i < groupCount - 1 ? `x${group}` : group;
  }).join("/");
};

const partialSuffix = (width: number): string =>
  width < TILE_WIDTH ? `.p/${width}` : "";

const encodeAddress = ({ index, width = TILE_WIDTH }: IndexAddress): string => {
  assertIndex(index);
  assertWidth(width);
  return `${encodeIndex(index)}${partialSuffix(width)}`;
};

export const tilePath = ({
  level,
  ...address
}: { readonly level: number; readonly index: bigint; readonly width?: number }): string => {
  assertLevel(level);
  return `tile/${level}/${encodeAddress(address)}`;
};

export const entriesPath = (address: { readonly index: bigint; readonly width?: number }): string =>
  `tile/entries/${encodeAddress(address)}`;

export type TileLevel = {
  readonly level: number;
  readonly fullTiles: bigint;
  readonly partialWidth: number;
};


const levelsFrom = (hashesAtLevel: bigint, level: number): readonly TileLevel[] =>
  hashesAtLevel === 0n
    ? []
    : [
        {
          level,
          fullTiles: hashesAtLevel / TILE_WIDTH_BIGINT,
          partialWidth: Number(hashesAtLevel % TILE_WIDTH_BIGINT),
        },
        ...levelsFrom(hashesAtLevel / TILE_WIDTH_BIGINT, level + 1),
      ];

export const tileLayout = (size: bigint): readonly TileLevel[] => {
  if (!isUint64(size)) {
    throw new RangeError(`tree size ${size} is outside uint64`);
  }
  return levelsFrom(size, 0);
};

export type TileIndex = {
  readonly level: number;
  readonly index: bigint;
};

export const tilesFilledBetween = ({
  fromSize,
  toSize,
}: {
  readonly fromSize: bigint;
  readonly toSize: bigint;
}): readonly TileIndex[] => {
  if (toSize < fromSize) {
    throw new RangeError(`tree size ${toSize} is smaller than ${fromSize}`);
  }
  return tileLayout(toSize).flatMap(({ level, fullTiles }) => {
    const fullBefore = (fromSize >> BigInt(BITS_PER_LEVEL * level)) / TILE_WIDTH_BIGINT;
    return Array.from({ length: Number(fullTiles - fullBefore) }, (_, i) => ({
      level,
      index: fullBefore + BigInt(i),
    }));
  });
};

export const partialTilesPrefix = ({ level, index }: TileIndex): string => `${tilePath({ level, index })}.p/`;

export const partialBundlesPrefix = (
  { index }: { readonly index: bigint },
  bundlePath: (address: BundleAddress) => string,
): string => `${bundlePath({ index, width: TILE_WIDTH })}.p/`;

const PARTIAL_WIDTHS = Array.from({ length: TILE_WIDTH - 1 }, (_, i) => i + 1);

export const partialPathsOf = (
  filled: readonly TileIndex[],
  bundlePath: (address: BundleAddress) => string,
): readonly string[] =>
  filled.flatMap(({ level, index }) => [
    ...PARTIAL_WIDTHS.map((width) => tilePath({ level, index, width })),
    ...(level === 0 ? PARTIAL_WIDTHS.map((width) => bundlePath({ index, width })) : []),
  ]);

export const partialPrefixesOf = (
  filled: readonly TileIndex[],
  bundlePath: (address: BundleAddress) => string,
): readonly string[] =>
  filled.flatMap((tile) => [
    partialTilesPrefix(tile),
    ...(tile.level === 0 ? [partialBundlesPrefix(tile, bundlePath)] : []),
  ]);

export type ParsedTilePath =
  | (TileAddress & { readonly kind: "tile" })
  | (BundleAddress & { readonly kind: "entries" });

const TILE_PATH = /^tile\/([0-9]|[1-5][0-9]|6[0-3]|entries)\/((?:x\d{3}\/)*\d{3})(?:\.p\/([1-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-5]))?$/;

export const parseTilePath = (path: string): ParsedTilePath | undefined => {
  const match = TILE_PATH.exec(path);
  if (match === null) {
    return undefined;
  }
  const [, level = "", digits = "", partialWidth] = match;
  const index = BigInt(digits.replaceAll("x", "").replaceAll("/", ""));
  if (!isUint64(index)) {
    return undefined;
  }
  const address = { index, width: partialWidth === undefined ? TILE_WIDTH : Number(partialWidth) };
  const parsed: ParsedTilePath = level === "entries" ? { kind: "entries", ...address } : { kind: "tile", level: Number(level), ...address };
  const canonical = parsed.kind === "entries" ? entriesPath(parsed) : tilePath(parsed);
  return canonical === path ? parsed : undefined;
};
