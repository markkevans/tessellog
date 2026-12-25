const MAX_UINT64 = 2n ** 64n - 1n;

export const UINT64_BYTES = 8;

export const isUint64 = (value: bigint): boolean => value >= 0n && value <= MAX_UINT64;

export const encodeUint64 = (value: bigint): Uint8Array => {
  const bytes = new Uint8Array(UINT64_BYTES);
  new DataView(bytes.buffer).setBigUint64(0, value);
  return bytes;
};

export const decodeUint64 = (bytes: Uint8Array): bigint => new DataView(bytes.buffer, bytes.byteOffset).getBigUint64(0);
