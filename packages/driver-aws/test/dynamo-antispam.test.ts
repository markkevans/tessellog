import { DeleteTableCommand, type DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { sha256 } from "@noble/hashes/sha2.js";
import { describeAntispamStore, describeSharedAntispamStore } from "@tessellog/driver-conformance";
import { describe, expect, it } from "vitest";
import { createDynamoAntispamStore, createTessellogTable } from "../src/index.js";
import { flociDynamo, freshTableName } from "./fixtures/floci.js";

const identity = (text: string): Uint8Array => sha256(new TextEncoder().encode(text));

type FreshTable = { readonly client: DynamoDBClient; readonly table: string; readonly cleanup: () => Promise<void> };

const freshTable = async (): Promise<FreshTable> => {
  const client = flociDynamo();
  const cleanup = async (): Promise<void> => client.destroy();
  try {
    const table = freshTableName();
    await createTessellogTable({ client, table });
    return { client, table, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
};

describeAntispamStore("the DynamoDB antispam store on Floci", async () => {
  const { client, table, cleanup } = await freshTable();
  return { store: createDynamoAntispamStore({ client, table }), cleanup };
});

describeSharedAntispamStore("the DynamoDB antispam store on Floci", async () => {
  const { client, table, cleanup } = await freshTable();
  return {
    subject: createDynamoAntispamStore({ client, table }),
    another: async () => createDynamoAntispamStore({ client, table }),
    cleanup,
  };
});

describe("surfacing DynamoDB antispam failures", () => {
  it("passes on DynamoDB errors", async () => {
    const { client, table, cleanup } = await freshTable();
    try {
      const store = createDynamoAntispamStore({ client, table });
      await client.send(new DeleteTableCommand({ TableName: table }));
      await expect(store.record([{ identity: identity("a"), index: 0n }], 1n)).rejects.toMatchObject({
        name: "ResourceNotFoundException",
      });
    } finally {
      await cleanup();
    }
  });
});
