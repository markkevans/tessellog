import { concatBytes } from "@noble/hashes/utils.js";
import { splitLengthPrefixed } from "./framing.js";
import { failure, type Result } from "./result.js";
import { TILE_WIDTH } from "./tiles.js";

const LENGTH_PREFIX_BYTES = 2;
const MAX_ENTRY_BYTES = 0xffff;

type Entries = readonly Uint8Array[];

const lengthPrefixed = (entry: Uint8Array): Uint8Array => {
  if (entry.length > MAX_ENTRY_BYTES) {
    throw new RangeError(
      `entry of ${entry.length} bytes exceeds ${MAX_ENTRY_BYTES}`,
    );
  }
  return concatBytes(Uint8Array.of(entry.length >> 8, entry.length & 0xff), entry);
};

export const encodeBundle = (entries: readonly Uint8Array[]): Uint8Array => {
  if (entries.length > TILE_WIDTH) {
    throw new RangeError(`bundle of ${entries.length} entries exceeds ${TILE_WIDTH}`);
  }
  return concatBytes(...entries.map(lengthPrefixed));
};

export const decodeBundle = (bundle: Uint8Array): Result<Entries> => {
  const entries = splitLengthPrefixed(bundle, LENGTH_PREFIX_BYTES);
  if (entries.ok && entries.value.length > TILE_WIDTH) {
    return failure(`bundle holds more than ${TILE_WIDTH} entries`);
  }
  return entries;
};
