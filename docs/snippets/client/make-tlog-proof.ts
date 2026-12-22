import type { LogClient } from "@tessellog/client";

export const proofFor = async (client: LogClient, index: bigint): Promise<Uint8Array> => {
  const proof = await client.tlogProof({ index });
  if (!proof.ok) throw new Error(proof.error);
  return proof.value;
};
