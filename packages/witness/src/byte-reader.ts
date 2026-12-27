export type ByteReader = {
  readonly read: (length: number) => Promise<Uint8Array | undefined>;
};

const joined = (chunks: readonly Uint8Array[], total: number): Uint8Array => {
  const bytes = new Uint8Array(total);
  chunks.reduce((offset, chunk) => {
    bytes.set(chunk, offset);
    return offset + chunk.length;
  }, 0);
  return bytes;
};

export const byteReader = (stream: ReadableStream<Uint8Array> | null): ByteReader => {
  const reader = (stream ?? new Blob([]).stream()).getReader();
  let buffered: Uint8Array = new Uint8Array();
  const fill = async (length: number): Promise<boolean> => {
    if (buffered.length >= length) {
      return true;
    }
    const chunks: Uint8Array[] = [buffered];
    let total = buffered.length;
    while (total < length) {
      const { done, value } = await reader.read().catch((): ReadableStreamReadResult<Uint8Array> => ({ done: true, value: undefined }));
      if (done) {
        buffered = joined(chunks, total);
        return false;
      }
      chunks.push(value);
      total += value.length;
    }
    buffered = joined(chunks, total);
    return true;
  };
  return {
    read: async (length) => {
      if (!(await fill(length))) {
        return undefined;
      }
      const bytes = buffered.subarray(0, length);
      buffered = buffered.subarray(length);
      return bytes;
    },
  };
};
