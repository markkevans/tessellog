import { describe, expect, it } from "vitest";
import {
  entriesPath,
  partialPathsOf,
  partialPrefixesOf,
  tilesFilledBetween,
} from "../src/index.js";

describe("finding tiles that became full as a tree grew", () => {
  it.each<[string, bigint, bigint, readonly { level: number; index: bigint }[]]>([
    ["no tile fills before 256 leaves", 0n, 255n, []],
    ["the first level-0 tile fills at 256", 0n, 256n, [{ level: 0, index: 0n }]],
    ["several level-0 tiles fill across a range", 255n, 513n, [{ level: 0, index: 0n }, { level: 0, index: 1n }]],
    ["an already-full tile is not listed again", 256n, 511n, []],
    [
      "the first level-1 tile fills at 65,536",
      65_535n,
      65_536n,
      [
        { level: 0, index: 255n },
        { level: 1, index: 0n },
      ],
    ],
    ["nothing fills when the size is unchanged", 70_000n, 70_000n, []],
  ])("%s", (_, fromSize, toSize, filled) => {
    expect(tilesFilledBetween({ fromSize, toSize })).toEqual(filled);
  });

  it("refuses a tree that shrank", () => {
    expect(() => tilesFilledBetween({ fromSize: 5n, toSize: 4n })).toThrow(new RangeError("tree size 4 is smaller than 5"));
  });
});

describe("listing the partial versions to remove", () => {
  it("lists every partial width of a filled level-0 tile and its bundle", () => {
    const paths = partialPathsOf([{ level: 0, index: 0n }], entriesPath);
    expect(paths).toHaveLength(510);
    expect(paths).toContain("tile/0/000.p/1");
    expect(paths).toContain("tile/0/000.p/255");
    expect(paths).toContain("tile/entries/000.p/128");
  });

  it("lists only tile partials for higher levels, which have no bundles", () => {
    const paths = partialPathsOf([{ level: 1, index: 0n }], entriesPath);
    expect(paths).toHaveLength(255);
    expect(paths.every((path) => path.startsWith("tile/1/000.p/"))).toBe(true);
  });

  it("lists the partial directories of filled tiles", () => {
    expect(
      partialPrefixesOf([
        { level: 0, index: 0n },
        { level: 1, index: 0n },
      ], entriesPath),
    ).toEqual(["tile/0/000.p/", "tile/entries/000.p/", "tile/1/000.p/"]);
  });

  it("names the partial directories of a tile far into the log by its full path", () => {
    expect(partialPrefixesOf([{ level: 0, index: 1_234_067n }], entriesPath)).toEqual([
      "tile/0/x001/x234/067.p/",
      "tile/entries/x001/x234/067.p/",
    ]);
  });
});
