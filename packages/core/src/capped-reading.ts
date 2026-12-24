export const readCapped = async (body: ReadableStream<Uint8Array> | null, limit: number): Promise<Uint8Array | undefined> => {
  const reader = (body ?? new Blob([]).stream()).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      const joined = new Uint8Array(total);
      chunks.reduce((offset, chunk) => {
        joined.set(chunk, offset);
        return offset + chunk.length;
      }, 0);
      return joined;
    }
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
};
