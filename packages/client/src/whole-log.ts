import {
  type Checkpoint,
  failure,
  integrate,
  type Result,
  rootHash,
  success,
  type Tile,
  type TileAddress,
  TILE_WIDTH,
  tilePath,
  toHex,
} from "@tessellog/core";
import { bundleWidth, equalBytes, TILE_WIDTH_BIGINT } from "@tessellog/core/internal";
import type { LogFetcher } from "./fetcher.js";
import type { ClientLayout } from "./layouts.js";
import { resultOf } from "./result-of.js";
import { readBundle } from "./streaming.js";
import { requireTile } from "./tiles.js";

type Rebuilt = {
  readonly size: bigint;
  readonly root: Uint8Array;
  readonly edge: ReadonlyMap<number, Tile>;
};

type WholeLog = { readonly fetcher: LogFetcher; readonly layout: ClientLayout; readonly checkpoint: Checkpoint };

const mismatch = (layout: ClientLayout, tile: Tile): string =>
  tile.level === 0
    ? `tile ${tilePath(tile)} does not match entry bundle ${layout.entriesPath({ index: tile.index, width: tile.width })}`
    : `tile ${tilePath(tile)} does not match the tiles below it`;

const compareTile = async (fetcher: LogFetcher, layout: ClientLayout, tile: Tile): Promise<Result<void>> => {
  const served = await resultOf(requireTile(fetcher)(tile));
  if (!served.ok) {
    return served;
  }
  return equalBytes(served.value, tile.hashes) ? success(undefined) : failure(mismatch(layout, tile));
};

const compareTiles = async (fetcher: LogFetcher, layout: ClientLayout, tiles: readonly Tile[]): Promise<Result<void>> => {
  const [first, ...rest] = tiles;
  if (first === undefined) {
    return success(undefined);
  }
  const compared = await compareTile(fetcher, layout, first);
  return compared.ok ? compareTiles(fetcher, layout, rest) : compared;
};

const fromEdge = (edge: ReadonlyMap<number, Tile>) => {
  const rebuilt = new Map([...edge.values()].map((tile) => [tilePath(tile), tile.hashes]));
  return requireTile({ readTile: async (address: TileAddress) => rebuilt.get(tilePath(address)) });
};

const addBundle = async ({ fetcher, layout, checkpoint }: WholeLog, rebuilt: Rebuilt, index: bigint): Promise<Result<Rebuilt>> => {
  const entries = await readBundle(fetcher, layout, { index, width: bundleWidth(index, checkpoint.size) });
  if (!entries.ok) {
    return entries;
  }
  const first = index * TILE_WIDTH_BIGINT;
  const integration = await integrate({
    fromSize: rebuilt.size,
    leafHashes: entries.value.map((entry, i) => layout.leafHash(entry, first + BigInt(i))),
    readTile: fromEdge(rebuilt.edge),
  });
  const full = integration.tiles.filter(({ width }) => width === TILE_WIDTH);
  const compared = await compareTiles(fetcher, layout, full);
  if (!compared.ok) {
    return compared;
  }
  const partial = integration.tiles.filter(({ width }) => width !== TILE_WIDTH);
  const edge = new Map([
    ...[...rebuilt.edge].filter(([level]) => !integration.tiles.some((tile) => tile.level === level)),
    ...partial.map((tile) => [tile.level, tile] as const),
  ]);
  return success({ size: integration.size, root: integration.rootHash, edge });
};

export const checkWholeLog = async (log: WholeLog): Promise<Result<Checkpoint>> => {
  const bundles = (log.checkpoint.size + TILE_WIDTH_BIGINT - 1n) / TILE_WIDTH_BIGINT;
  let rebuilt: Rebuilt = { size: 0n, root: rootHash([]), edge: new Map() };
  for (let index = 0n; index < bundles; index += 1n) {
    const next = await addBundle(log, rebuilt, index);
    if (!next.ok) {
      return next;
    }
    rebuilt = next.value;
  }
  const compared = await compareTiles(log.fetcher, log.layout, [...rebuilt.edge.values()]);
  if (!compared.ok) {
    return compared;
  }
  return equalBytes(rebuilt.root, log.checkpoint.rootHash)
    ? success(log.checkpoint)
    : failure(`the entries give root ${toHex(rebuilt.root)}, but the checkpoint is signed with root ${toHex(log.checkpoint.rootHash)}`);
};
