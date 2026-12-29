import { describe, expect, it } from "vitest";
import { subtreeHasher } from "../src/tile-hashes.js";
import { leafHashesFor, tileReaderFor } from "./fixtures/tiles.js";

describe("hashing a range of leaves from tiles", () => {
  it.each([
    [3n, 3n],
    [4n, 2n],
  ])("refuses the range [%i, %i), which holds no leaves", async (start, end) => {
    const readTile = await tileReaderFor(leafHashesFor(8));
    await expect(subtreeHasher(8n, readTile)(start, end)).rejects.toEqual(new RangeError(`[${start}, ${end}) holds no leaves`));
  });
});
