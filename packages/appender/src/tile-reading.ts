import { rootFromTiles, tilePath, toHex, type TileAddress } from "@tessellog/core";
import type { LogDriver, TreeState } from "./driver.js";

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
  if (toHex(await rootFromTiles({ treeSize: size, readTile: requireTile(driver) })) !== toHex(rootHash)) {
    throw new Error(`the stored tiles don't reproduce the tree's recorded root at size ${size}: has storage been altered?`);
  }
};
