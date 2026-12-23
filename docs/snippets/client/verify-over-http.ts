import { createHttpFetcher, createLogClient } from "@tessellog/client";
import { createFileCheckpointStore } from "@tessellog/client/node";
import { verifierFromKey } from "@tessellog/core";

const client = createLogClient({
  fetcher: createHttpFetcher({ baseUrl: "https://log.example.com/" }),
  logVerifier: verifierFromKey("example.com/my-log+afda4ace+AcOem5yfbPSq9fNpNGwfDJ+fU8XvGDaJweXRm65tp4RB"),
  trustStore: createFileCheckpointStore({ path: "trusted-checkpoint" }),
});

export const checkEntry = (entry: Uint8Array, index: bigint) => client.verifyEntry({ entry, index });
