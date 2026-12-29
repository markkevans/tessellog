import { type Checkpoint, failure, type Result, verifyGrowthFromTiles } from "@tessellog/core";
import type { LogFetcher } from "./fetcher.js";
import { resultOf } from "./result-of.js";
import { requireTile } from "./tiles.js";

export const checkConsistencyWith =
  (fetcher: LogFetcher) =>
  async (older: Checkpoint, newer: Checkpoint): Promise<Result<void>> => {
    if (newer.size < older.size) {
      return failure(`newer checkpoint of size ${newer.size} is smaller than older checkpoint of size ${older.size}`);
    }
    const checked = await resultOf(verifyGrowthFromTiles({ older, newer, readTile: requireTile(fetcher) }));
    return checked.ok ? checked.value : checked;
  };
