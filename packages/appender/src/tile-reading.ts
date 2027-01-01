import { tilePath, type TileAddress } from "@tessellog/core";
import { equalBytes, rootFromTiles } from "@tessellog/core/internal";
import type { LogDriver, TreeState } from "./log-driver.js";

export const requireTile =
  (driver: LogDriver) =>
  async (address: TileAddress): Promise<Uint8Array> => {
    const tile = await driver.readTile(address);
    if (tile === undefined) {
      throw new Error(`missing tile ${tilePath(address)}`);
    }
    return tile;
  };

export const requireTilesReproduce = async (driver: LogDriver, { size, rootHash }: TreeState): Promise<void> => {
  if (!equalBytes(await rootFromTiles({ treeSize: size, readTile: requireTile(driver) }), rootHash)) {
    throw new Error(`the stored tiles don't reproduce the tree's recorded root at size ${size}: has storage been altered?`);
  }
};
