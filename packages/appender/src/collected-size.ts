const GC_STATE = ".state/gc";
const DECIMAL_LINE = /^(0|[1-9]\d*)\n$/;
const RESTORE_GC_STATE = "restore it, or delete it to collect partial tiles from the start";

export const formatCollectedSize = (size: bigint): Uint8Array => new TextEncoder().encode(`${size}\n`);

export const parseCollectedSize = (stored: Uint8Array | undefined, upToSize: bigint): bigint => {
  if (stored === undefined) {
    return 0n;
  }
  const text = new TextDecoder().decode(stored);
  if (!DECIMAL_LINE.test(text)) {
    throw new Error(`corrupt ${GC_STATE}: ${RESTORE_GC_STATE}`);
  }
  const collected = BigInt(text.trim());
  if (collected > upToSize) {
    throw new Error(`${GC_STATE} says ${collected} entries were collected, more than the ${upToSize} being collected now: ${RESTORE_GC_STATE}`);
  }
  return collected;
};
