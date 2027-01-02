import { DeleteTableCommand } from "@aws-sdk/client-dynamodb";
import { sha256 } from "@noble/hashes/sha2.js";
import { describeAntispamStore, describeSharedAntispamStore } from "@tessellog/driver-conformance";
import { describe, expect, it } from "vitest";
import { createDynamoAntispamStore } from "../src/index.js";
import { freshAws } from "./fixtures/floci.js";

const identity = (text: string): Uint8Array => sha256(new TextEncoder().encode(text));

describeAntispamStore("the DynamoDB antispam store on Floci", async () => {
  const { dynamo: client, table, cleanup } = await freshAws();
  return { store: await createDynamoAntispamStore({ client, table }), cleanup };
});

describeSharedAntispamStore("the DynamoDB antispam store on Floci", async () => {
  const { dynamo: client, table, cleanup } = await freshAws();
  return {
    subject: await createDynamoAntispamStore({ client, table }),
    another: () => createDynamoAntispamStore({ client, table }),
    cleanup,
  };
});

describe("surfacing DynamoDB antispam failures", () => {
  it("passes on DynamoDB errors", async () => {
    const { dynamo: client, table, cleanup } = await freshAws();
    try {
      const store = await createDynamoAntispamStore({ client, table });
      await client.send(new DeleteTableCommand({ TableName: table }));
      await expect(store.record([{ identity: identity("a"), index: 0n }], 1n)).rejects.toMatchObject({
        name: "ResourceNotFoundException",
      });
    } finally {
      await cleanup();
    }
  });
});
