import { describe, expect, it } from "vitest";
import { failure, success } from "../src/index.js";

describe("building results", () => {
  it("wraps a value as a success", () => {
    expect(success(42)).toEqual({ ok: true, value: 42 });
  });

  it("wraps a message as a failure", () => {
    expect(failure("no such entry")).toEqual({ ok: false, error: "no such entry" });
  });
});
