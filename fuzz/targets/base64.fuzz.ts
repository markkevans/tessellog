import { decodeBase64, encodeBase64 } from "@tessellog/core";
import { fail } from "./fixtures.js";

export const fuzz = (data: Buffer): void => {
  const text = data.toString("latin1");
  const decoded = decodeBase64(text);
  if (decoded !== undefined && encodeBase64(decoded) !== text) {
    fail("decoded base64 does not encode back to its text");
  }
};
