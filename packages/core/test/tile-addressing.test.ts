import { describe, expect, it } from "vitest";
import { entriesPath, tilePath } from "../src/index.js";
import { parseTilePath } from "../src/internal.js";

describe("addressing hash tiles (tlog-tiles)", () => {
  it("writes the level and a zero-padded three-digit index", () => {
    expect(tilePath({ level: 0, index: 0n })).toBe("tile/0/000");
    expect(tilePath({ level: 1, index: 5n })).toBe("tile/1/005");
  });

  it("splits large indices into x-prefixed groups of three digits", () => {
    expect(tilePath({ level: 0, index: 1000n })).toBe("tile/0/x001/000");
    expect(tilePath({ level: 2, index: 1_234_067n })).toBe(
      "tile/2/x001/x234/067",
    );
  });

  it("supports the full uint64 index range", () => {
    expect(tilePath({ level: 0, index: 2n ** 64n - 1n })).toBe(
      "tile/0/x018/x446/x744/x073/x709/x551/615",
    );
  });

  it("marks partial tiles with their width", () => {
    expect(tilePath({ level: 0, index: 273n, width: 112 })).toBe(
      "tile/0/273.p/112",
    );
  });

  it("omits the partial suffix for a full-width tile", () => {
    expect(tilePath({ level: 0, index: 7n, width: 256 })).toBe("tile/0/007");
  });
});

describe("addressing entry bundles (tlog-tiles)", () => {
  it("uses the same index encoding under tile/entries", () => {
    expect(entriesPath({ index: 1_234_067n })).toBe(
      "tile/entries/x001/x234/067",
    );
  });

  it("marks partial bundles with their width", () => {
    expect(entriesPath({ index: 0n, width: 1 })).toBe("tile/entries/000.p/1");
  });
});

describe("rejecting addresses outside the tlog-tiles spec", () => {
  it("rejects levels above 63", () => {
    expect(() => tilePath({ level: 64, index: 0n })).toThrow(new RangeError("tile level 64 must be an integer in 0..63"));
  });

  it("rejects negative or fractional levels", () => {
    expect(() => tilePath({ level: -1, index: 0n })).toThrow(new RangeError("tile level -1 must be an integer in 0..63"));
    expect(() => tilePath({ level: 1.5, index: 0n })).toThrow(new RangeError("tile level 1.5 must be an integer in 0..63"));
  });

  it("rejects negative indices", () => {
    expect(() => entriesPath({ index: -1n })).toThrow(new RangeError("tile index -1 is outside uint64"));
  });

  it("rejects indices beyond uint64", () => {
    expect(() => entriesPath({ index: 2n ** 64n })).toThrow(new RangeError("tile index 18446744073709551616 is outside uint64"));
  });

  it("rejects empty or over-wide tiles", () => {
    expect(() => entriesPath({ index: 0n, width: 0 })).toThrow(new RangeError("tile width 0 must be an integer in 1..256"));
    expect(() => entriesPath({ index: 0n, width: 257 })).toThrow(new RangeError("tile width 257 must be an integer in 1..256"));
    expect(() => tilePath({ level: 0, index: 0n, width: 2.5 })).toThrow(
      new RangeError("tile width 2.5 must be an integer in 1..256"),
    );
  });
});

describe("reading tile and bundle paths", () => {
  it.each([
    ["tile/0/000", { kind: "tile", level: 0, index: 0n, width: 256 }],
    ["tile/2/x001/x234/067", { kind: "tile", level: 2, index: 1_234_067n, width: 256 }],
    ["tile/0/273.p/112", { kind: "tile", level: 0, index: 273n, width: 112 }],
    ["tile/63/x018/x446/x744/x073/x709/x551/615", { kind: "tile", level: 63, index: 2n ** 64n - 1n, width: 256 }],
    ["tile/entries/000.p/1", { kind: "entries", index: 0n, width: 1 }],
    ["tile/entries/x001/x234/067", { kind: "entries", index: 1_234_067n, width: 256 }],
  ])("reads %j", (path, address) => {
    expect(parseTilePath(path)).toEqual(address);
  });

  it.each([
    "",
    "checkpoint",
    ".state/lock",
    "tile/0/x1/000",
    "tile/0/000.p/0",
    "tile/0/000.p/256",
    "tile/0/x000/000",
    "tile/64/000",
    "tile/0/x000/000.p/1",
    "tile/entries/x000/000.p/1",
    "xtile/0/000.p/1",
    "tile/0/000/",
    "tile/0/x018/x446/x744/x073/x709/x551/616",
  ])("refuses %j, which is not a canonical tlog-tiles path", (path) => {
    expect(parseTilePath(path)).toBeUndefined();
  });
});
