import { hexToBytes } from "@noble/hashes/utils.js";
import { failure, success, type Result } from "./result.js";

const LOWERCASE_HEX = /^(?:[0-9a-f]{2})*$/;

export const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export const fromHex = (hex: string): Result<Uint8Array> =>
  LOWERCASE_HEX.test(hex) ? success(hexToBytes(hex)) : failure("not lowercase hex");

export const equalBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((byte, i) => byte === b[i]);
