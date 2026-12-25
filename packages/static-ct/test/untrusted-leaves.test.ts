import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decodeTileLeaves, encodeTileLeaf } from "../src/index.js";
import { CERTIFICATE_ENTRY, PRECERTIFICATE_ENTRY } from "./fixtures.js";

const VALID = Uint8Array.from([...encodeTileLeaf(CERTIFICATE_ENTRY, 0n), ...encodeTileLeaf(PRECERTIFICATE_ENTRY, 1n)]);

const damaged = fc
  .tuple(fc.array(fc.tuple(fc.nat(), fc.integer({ min: 0, max: 255 })), { maxLength: 6 }), fc.nat({ max: VALID.length }))
  .map(([edits, cut]) => {
    const edited = Uint8Array.from(VALID, (byte, i) => edits.find(([at]) => at % VALID.length === i)?.[1] ?? byte);
    return edited.slice(0, cut === 0 ? VALID.length : cut);
  });

describe("decoding static-CT data tiles from untrusted bytes", () => {
  it("returns a result for any bytes and never throws", async () => {
    await fc.assert(
      fc.property(fc.oneof(fc.uint8Array({ maxLength: 2_000 }), damaged), (bytes) => {
        expect("ok" in decodeTileLeaves(bytes)).toBe(true);
      }),
    );
  });
});
