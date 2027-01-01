import { describe, expect, it } from "vitest";
import { messageOf } from "../src/internal.js";

describe("describing whatever was thrown", () => {
  it.each<[string, unknown, string]>([
    ["an Error", new TypeError("fetch failed"), "fetch failed"],
    ["a string", "connection reset", "connection reset"],
    ["a number", 503, "503"],
    ["nothing", undefined, "undefined"],
  ])("gives the message of %s", (_, thrown, message) => {
    expect(messageOf(thrown)).toBe(message);
  });
});
