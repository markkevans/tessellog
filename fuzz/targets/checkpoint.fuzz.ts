import { formatCheckpoint, parseCheckpoint } from "@tessellog/core";
import { fail } from "./fixtures.js";

export const fuzz = (data: Buffer): void => {
  const text = data.toString("utf8");
  const parsed = parseCheckpoint(text);
  if (parsed.ok && formatCheckpoint(parsed.value) !== text) {
    fail("a parsed checkpoint does not format back to its text");
  }
};
