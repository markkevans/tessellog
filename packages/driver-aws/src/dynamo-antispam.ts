import { GetItemCommand, PutItemCommand, type DynamoDBClient } from "@aws-sdk/client-dynamodb";
import type { AntispamStore } from "@tessellog/appender/driver";
import { toHex } from "@tessellog/core";
import { requireFormat } from "@tessellog/core/internal";
import { z } from "zod";
import { ignoring } from "./aws-errors.js";
import { NumberAttribute } from "./dynamo.js";

const FOLLOWED = { pk: { S: "antispam-followed" }, sk: { N: "0" } };

const FORMAT = { pk: { S: "format#antispam" }, sk: { N: "0" } };

const MarkerItem = z.object({ marker: z.object({ S: z.string() }) }).transform(({ marker }) => marker.S);

const IndexItem = z.object({ index: NumberAttribute }).transform(({ index }) => index);

const FollowedItem = z.object({ size: NumberAttribute }).transform(({ size }) => size);

const identityKey = (identity: Uint8Array) => ({ pk: { S: `antispam#${toHex(identity)}` }, sk: { N: "0" } });

export const createDynamoAntispamStore = async ({
  client,
  table,
}: {
  readonly client: DynamoDBClient;
  readonly table: string;
}): Promise<AntispamStore> => {
  const read = async (key: ReturnType<typeof identityKey>) =>
    (await client.send(new GetItemCommand({ TableName: table, Key: key, ConsistentRead: true }))).Item;
  await requireFormat({
    kind: "antispam",
    reads: 1,
    where: `DynamoDB table ${table}`,
    path: "the item format#antispam",
    read: async () => {
      const item = await read(FORMAT);
      return item === undefined ? undefined : (MarkerItem.safeParse(item).data ?? "");
    },
    write: async (marker) => {
      await client
        .send(new PutItemCommand({ TableName: table, Item: { ...FORMAT, marker: { S: marker } }, ConditionExpression: "attribute_not_exists(pk)" }))
        .catch(ignoring("ConditionalCheckFailedException"));
    },
  });
  return {
    lookup: async (identity) => {
      const item = await read(identityKey(identity));
      return item === undefined ? undefined : IndexItem.parse(item);
    },
    followedSize: async () => {
      const item = await read(FOLLOWED);
      return item === undefined ? 0n : FollowedItem.parse(item);
    },
    record: async (entries, followedSize) => {
      await Promise.all(
        entries.map(({ identity, index }) =>
          client
            .send(
              new PutItemCommand({
                TableName: table,
                Item: { ...identityKey(identity), index: { N: index.toString() } },
                ConditionExpression: "attribute_not_exists(pk)",
              }),
            )
            .catch(ignoring("ConditionalCheckFailedException")),
        ),
      );
      await client.send(
        new PutItemCommand({ TableName: table, Item: { ...FOLLOWED, size: { N: followedSize.toString() } } }),
      );
    },
  };
};
