import { leafHash } from "@tessellog/core";
import { verifyTlogProof } from "@tessellog/core/experimental";
import { logVerifier, ORIGIN } from "./fixtures.js";

const LEAF = leafHash(new TextEncoder().encode("entry 3"));

export const fuzz = async (data: Buffer): Promise<void> => {
  await verifyTlogProof({ proof: Uint8Array.from(data), leafHash: LEAF, origin: ORIGIN, logVerifier });
};
