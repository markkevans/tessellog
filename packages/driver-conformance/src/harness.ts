import { sha256 } from "@noble/hashes/sha2.js";

export const using = async <H extends { readonly cleanup: () => Promise<void> }, R>(
  setup: () => Promise<H>,
  test: (harness: H) => Promise<R>,
): Promise<R> => {
  const harness = await setup();
  try {
    return await test(harness);
  } finally {
    await harness.cleanup();
  }
};

export const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

export const identity = (text: string): Uint8Array => sha256(bytes(text));
