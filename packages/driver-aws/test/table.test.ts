import { DeleteTableCommand, DescribeTableCommand } from "@aws-sdk/client-dynamodb";
import { describe, expect, it } from "vitest";
import { createTessellogTable } from "../src/index.js";
import { flociDynamo, freshTableName } from "./fixtures/floci.js";

describe("creating the DynamoDB table", () => {
  it("can be run again on every start, leaving the existing table as it is", async () => {
    const client = flociDynamo();
    const table = freshTableName();
    try {
      await createTessellogTable({ client, table });
      await expect(createTessellogTable({ client, table })).resolves.toBeUndefined();
      const described = await client.send(new DescribeTableCommand({ TableName: table }));
      expect(described.Table?.KeySchema).toEqual([
        { AttributeName: "pk", KeyType: "HASH" },
        { AttributeName: "sk", KeyType: "RANGE" },
      ]);
    } finally {
      await client.send(new DeleteTableCommand({ TableName: table })).catch(() => undefined);
      client.destroy();
    }
  });

  it("still reports other failures, such as an invalid table name", async () => {
    const client = flociDynamo();
    try {
      await expect(createTessellogTable({ client, table: "x" })).rejects.toThrow();
    } finally {
      client.destroy();
    }
  });
});
