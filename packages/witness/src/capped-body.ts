export const readCapped = async (body: ReadableStream<Uint8Array> | null, limit: number): Promise<Uint8Array | undefined> => {
  const reader = (body ?? new Blob([]).stream()).getReader();
  const buffer = new Uint8Array(limit);
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return buffer.slice(0, total);
    }
    if (total + value.length > limit) {
      await reader.cancel();
      return undefined;
    }
    buffer.set(value, total);
    total += value.length;
  }
};
