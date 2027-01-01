import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decodeBatchPayload, encodeBatchPayload } from "../src/internal.js";

const sha256 = (bytes: Uint8Array): Uint8Array => new Uint8Array(createHash("sha256").update(bytes).digest());

const ENTRIES = [Uint8Array.of(1, 2), new Uint8Array(), Uint8Array.of(3)];

describe("encoding a sequenced batch's entries", () => {
  it("prefixes each entry with its length as four big-endian bytes, and gives the payload's SHA-256", () => {
    const expected = Uint8Array.of(0, 0, 0, 2, 1, 2, 0, 0, 0, 0, 0, 0, 0, 1, 3);
    expect(encodeBatchPayload(ENTRIES)).toEqual({ payload: expected, digest: sha256(expected) });
  });
});

describe("decoding a sequenced batch's entries", () => {
  const encoded = encodeBatchPayload(ENTRIES);

  it("reads back what was encoded", () => {
    expect(decodeBatchPayload("batch", encoded.payload, { count: 3n, digest: encoded.digest })).toEqual(ENTRIES);
  });

  it("reads a batch of very many entries without running out of stack", () => {
    const payload = new Uint8Array(4 * 200_000);
    expect(decodeBatchPayload("batch", payload, { count: 200_000n, digest: sha256(payload) })).toHaveLength(200_000);
  });

  it.each([
    ["an entry longer than the batch", Uint8Array.of(0, 0, 0, 9, 1)],
    ["a truncated length prefix", Uint8Array.of(0, 0)],
    ["no entries", new Uint8Array()],
  ])("refuses a batch holding %s", (_, payload) => {
    expect(() => decodeBatchPayload("batch", payload, { count: 1n, digest: sha256(payload) })).toThrow(new Error("corrupt sequenced batch batch"));
  });

  it("refuses a batch holding a different number of entries than was sequenced", () => {
    expect(() => decodeBatchPayload("batch", encoded.payload, { count: 2n, digest: encoded.digest })).toThrow(
      new Error("corrupt sequenced batch batch: its entries don't match what was sequenced"),
    );
  });

  it("refuses a batch whose entries changed after it was sequenced", () => {
    const changed = encodeBatchPayload([Uint8Array.of(1, 9), new Uint8Array(), Uint8Array.of(3)]);
    expect(() => decodeBatchPayload("batch", changed.payload, { count: 3n, digest: encoded.digest })).toThrow(
      new Error("corrupt sequenced batch batch: its entries don't match what was sequenced"),
    );
  });
});
