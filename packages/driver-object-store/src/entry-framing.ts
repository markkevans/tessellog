import { concatBytes } from "@noble/hashes/utils.js";
import { splitLengthPrefixed } from "@tessellog/core";

const LENGTH_BYTES = 4;

const lengthPrefix = (length: number): Uint8Array => {
  const prefix = new Uint8Array(LENGTH_BYTES);
  new DataView(prefix.buffer).setUint32(0, length);
  return prefix;
};

export const encodeEntries = (entries: readonly Uint8Array[]): Uint8Array =>
  concatBytes(...entries.flatMap((entry) => [lengthPrefix(entry.length), entry]));

export const decodeEntries = (name: string, bytes: Uint8Array): readonly Uint8Array[] => {
  const entries = splitLengthPrefixed(bytes, LENGTH_BYTES);
  if (!entries.ok) {
    throw new Error(`corrupt sequenced batch ${name}`);
  }
  return entries.value;
};
