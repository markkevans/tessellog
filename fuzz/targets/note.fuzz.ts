import { openCheckpoint, openNote } from "@tessellog/core";
import { logVerifier, ORIGIN, witnessVerifier } from "./fixtures.js";

export const fuzz = async (data: Buffer): Promise<void> => {
  const message = Uint8Array.from(data);
  await openNote({ message, verifiers: [logVerifier, witnessVerifier] });
  await openCheckpoint({ message, origin: ORIGIN, logVerifier, otherVerifiers: [witnessVerifier] });
};
