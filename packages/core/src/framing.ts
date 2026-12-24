import { failure, success, type Result } from "./result.js";

type Frame = { readonly entry: Uint8Array } | { readonly error: string };

const isEntry = (frame: Frame): frame is { readonly entry: Uint8Array } => "entry" in frame;
const isError = (frame: Frame): frame is { readonly error: string } => "error" in frame;

function* frames(bytes: Uint8Array, prefixBytes: 2 | 4): Generator<Frame> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  while (offset < bytes.length) {
    if (offset + prefixBytes > bytes.length) {
      yield { error: `truncated length prefix at offset ${offset}` };
      return;
    }
    const length = prefixBytes === 2 ? view.getUint16(offset) : view.getUint32(offset);
    const start = offset + prefixBytes;
    const remaining = bytes.length - start;
    if (length > remaining) {
      yield { error: `entry at offset ${offset} needs ${length} bytes but ${remaining} remain` };
      return;
    }
    yield { entry: bytes.slice(start, start + length) };
    offset = start + length;
  }
}

export const splitLengthPrefixed = (bytes: Uint8Array, prefixBytes: 2 | 4): Result<readonly Uint8Array[]> => {
  const all = [...frames(bytes, prefixBytes)];
  const failed = all.find(isError);
  return failed === undefined ? success(all.filter(isEntry).map(({ entry }) => entry)) : failure(failed.error);
};
