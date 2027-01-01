import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { canonicalJson, JsonValueSchema } from "../src/canonical-json.js";

const vectors = new URL("./vectors/jcs/", import.meta.url);
const read = (folder: string, name: string): string => readFileSync(new URL(`${folder}/${name}`, vectors), "utf8");
const names = readdirSync(new URL("input/", vectors)).filter((name) => name.endsWith(".json"));

describe("encoding records canonically (RFC 8785)", () => {
  it.each(names)("matches the reference output for %s", (name) => {
    const value = JsonValueSchema.parse(JSON.parse(read("input", name)));
    expect(canonicalJson(value)).toBe(read("output", name));
  });

  it("gives the same bytes whatever order the keys were written in", () => {
    expect(canonicalJson({ b: 1, a: [true, null] })).toBe(canonicalJson({ a: [true, null], b: 1 }));
  });

  it("refuses values that are not JSON", () => {
    expect(JsonValueSchema.safeParse({ when: new Date(0) }).success).toBe(false);
    expect(JsonValueSchema.safeParse({ amount: Number.NaN }).success).toBe(false);
  });

  it("refuses a value that contains itself", () => {
    const looped: { readonly items: unknown[] } = { items: [] };
    looped.items.push({ back: looped });
    expect(JsonValueSchema.safeParse(looped).error?.issues).toEqual([
      expect.objectContaining({ path: ["items", "0", "back"], message: "a value can't contain itself" }),
    ]);
  });

  it("accepts the same value appearing twice, which is not a loop", () => {
    const shared = { a: 1 };
    expect(JsonValueSchema.safeParse({ first: shared, second: [shared] }).success).toBe(true);
  });
});
