import { describe, expect, it } from "vitest";
import { readCapped } from "../src/internal.js";

const streamOf = (chunks: readonly Uint8Array[]): ReadableStream<Uint8Array> => {
  const position = { next: 0 };
  return new ReadableStream({
    pull: (controller) => {
      const chunk = chunks[position.next];
      position.next += 1;
      if (chunk === undefined) {
        controller.close();
        return;
      }
      controller.enqueue(chunk);
    },
  });
};

describe("reading a stream up to a limit", () => {
  it("joins the chunks of a stream within the limit", async () => {
    expect(await readCapped(streamOf([Uint8Array.of(1, 2), Uint8Array.of(3)]), 3)).toEqual(Uint8Array.of(1, 2, 3));
  });

  it("gives up as soon as the stream passes the limit", async () => {
    expect(await readCapped(streamOf([Uint8Array.of(1, 2), Uint8Array.of(3, 4)]), 3)).toBeUndefined();
  });

  it("reads a missing body as empty", async () => {
    expect(await readCapped(null, 10)).toEqual(new Uint8Array());
  });

  it("reads tens of thousands of one-byte chunks quickly", async () => {
    const started = performance.now();
    const read = await readCapped(streamOf(Array.from({ length: 65_535 }, () => Uint8Array.of(7))), 65_535);
    expect(read).toHaveLength(65_535);
    expect(performance.now() - started).toBeLessThan(3_000);
  }, 30_000);
});
