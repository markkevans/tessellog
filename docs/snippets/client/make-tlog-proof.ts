import type { LogClientOptions } from "@tessellog/client";
import { createTlogProofMaker } from "@tessellog/client/experimental";

export const proofFor = async (options: LogClientOptions, index: bigint): Promise<Uint8Array> => {
  const proof = await createTlogProofMaker(options).make({ index });
  if (!proof.ok) throw new Error(proof.error);
  return proof.value;
};
