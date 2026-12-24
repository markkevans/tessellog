import { describe, expect, it } from "vitest";
import { decodeEntries, encodeEntries } from "../src/index.js";

describe("framing the entries of a sequenced batch", () => {
  it("reads back what it wrote", () => {
    const entries = [Uint8Array.of(1, 2), new Uint8Array(), Uint8Array.of(3)];
    expect(decodeEntries("batch", encodeEntries(entries))).toEqual(entries);
  });

  it("reads a batch of very many entries without running out of stack", () => {
    expect(decodeEntries("batch", new Uint8Array(4 * 200_000))).toHaveLength(200_000);
  });

  it.each([
    ["an entry longer than the batch", Uint8Array.of(0, 0, 0, 9, 1)],
    ["a truncated length prefix", Uint8Array.of(0, 0)],
  ])("refuses a batch holding %s", (_, bytes) => {
    expect(() => decodeEntries("batch", bytes)).toThrow("corrupt sequenced batch batch");
  });
});
