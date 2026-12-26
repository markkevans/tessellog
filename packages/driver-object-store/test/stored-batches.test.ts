import { describe, expect, it } from "vitest";
import { createMemoryObjectStore, readStoredBatch, storeBatchPayload } from "../src/index.js";

const ENTRIES = [Uint8Array.of(1, 2), Uint8Array.of(3)];

describe("storing a sequenced batch's entries for a coordinator", () => {
  it("reads back the entries it stored, at the batch's first index", async () => {
    const payloads = createMemoryObjectStore();
    const { key, hash } = await storeBatchPayload(payloads, ENTRIES);
    expect(await readStoredBatch(payloads, { firstIndex: 7n, key, count: 2n, hash })).toEqual({ firstIndex: 7n, entries: ENTRIES });
  });

  it("refuses a missing payload", async () => {
    await expect(readStoredBatch(createMemoryObjectStore(), { firstIndex: 0n, key: "gone", count: 1n, hash: "00" })).rejects.toThrow(
      new Error("missing sequenced batch gone"),
    );
  });

  it("refuses a recorded hash that isn't hex", async () => {
    const payloads = createMemoryObjectStore();
    const { key } = await storeBatchPayload(payloads, ENTRIES);
    await expect(readStoredBatch(payloads, { firstIndex: 0n, key, count: 2n, hash: "not hex" })).rejects.toThrow(
      new Error(`corrupt sequenced batch ${key}: its recorded hash isn't hex`),
    );
  });
});
