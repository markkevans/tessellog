import { decodeBundle, encodeBundle } from "@tessellog/core";
import { fail, sameBytes } from "./fixtures.js";

export const fuzz = (data: Buffer): void => {
  const bytes = Uint8Array.from(data);
  const decoded = decodeBundle(bytes);
  if (decoded.ok && !sameBytes(encodeBundle(decoded.value), bytes)) {
    fail("a decoded entry bundle does not encode back to its bytes");
  }
};
