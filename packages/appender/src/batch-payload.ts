import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes } from "@noble/hashes/utils.js";
import { equalBytes, splitLengthPrefixed } from "@tessellog/core/internal";

const LENGTH_BYTES = 4;

export type BatchPayload = { readonly payload: Uint8Array; readonly digest: Uint8Array };

const lengthPrefix = (length: number): Uint8Array => {
  const prefix = new Uint8Array(LENGTH_BYTES);
  new DataView(prefix.buffer).setUint32(0, length);
  return prefix;
};

export const encodeBatchPayload = (entries: readonly Uint8Array[]): BatchPayload => {
  const payload = concatBytes(...entries.flatMap((entry) => [lengthPrefix(entry.length), entry]));
  return { payload, digest: sha256(payload) };
};

export const decodeBatchPayload = (
  name: string,
  payload: Uint8Array,
  sequenced: { readonly count: bigint; readonly digest: Uint8Array },
): readonly Uint8Array[] => {
  const entries = splitLengthPrefixed(payload, LENGTH_BYTES);
  if (!entries.ok || entries.value.length === 0) {
    throw new Error(`corrupt sequenced batch ${name}`);
  }
  if (BigInt(entries.value.length) !== sequenced.count || !equalBytes(sha256(payload), sequenced.digest)) {
    throw new Error(`corrupt sequenced batch ${name}: its entries don't match what was sequenced`);
  }
  return entries.value;
};
