import { describe, expect, it } from "vitest";
import { isPowerOfTwo } from "../src/bits.js";

describe("recognising powers of two", () => {
  it.each([1n, 2n, 4n, 256n, 1n << 63n])("counts %i as a power of two", (n) => {
    expect(isPowerOfTwo(n)).toBe(true);
  });

  it.each([0n, 3n, 6n, 255n, (1n << 63n) + 1n])("does not count %i as a power of two", (n) => {
    expect(isPowerOfTwo(n)).toBe(false);
  });
});
