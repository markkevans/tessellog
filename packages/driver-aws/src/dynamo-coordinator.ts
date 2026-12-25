import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import {
  DeleteItemCommand,
  GetItemCommand,
  PutItemCommand,
  QueryCommand,
  TransactWriteItemsCommand,
  UpdateItemCommand,
  type AttributeValue,
  type DynamoDBClient,
} from "@aws-sdk/client-dynamodb";
import type { SequencedBatch, TreeState } from "@tessellog/appender";
import { rootHash } from "@tessellog/core";
import {
  decodeSequencedBatch,
  encodeEntries,
  payloadHash,
  type Coordinator,
  type ObjectStore,
} from "@tessellog/driver-object-store";
import { z } from "zod";
import { ignoring, isAwsError, NumberAttribute } from "./dynamo.js";

type Item = Readonly<Record<string, AttributeValue>>;

const BinaryAttribute = z.object({ B: z.instanceof(Uint8Array) }).transform(({ B }) => B);
const StringAttribute = z.object({ S: z.string() }).transform(({ S }) => S);

const CounterItem = z.object({ next: NumberAttribute });
const StateItem = z.object({ size: NumberAttribute, root: BinaryAttribute });
const BatchItem = z
  .object({ sk: NumberAttribute, key: StringAttribute, count: NumberAttribute, hash: StringAttribute.optional() })
  .transform(({ sk, key, count, hash }) => ({ firstIndex: sk, key, count, hash }));
const BatchItems = z.array(BatchItem);

type Batch = z.output<typeof BatchItem>;

const DEFAULT_PAGE_SIZE = 100;
const DEFAULT_RESERVE_ATTEMPTS = 8;
const DEFAULT_RESERVE_BACKOFF_MS = 20;
const MAX_RESERVE_BACKOFF_MS = 1000;
const COUNTER = { pk: { S: "counter" }, sk: { N: "0" } };
const STATE = { pk: { S: "state" }, sk: { N: "0" } };

export const createDynamoCoordinator = async ({
  client,
  table,
  payloads,
  pageSize = DEFAULT_PAGE_SIZE,
  reserveAttempts = DEFAULT_RESERVE_ATTEMPTS,
  reserveBackoffMs = DEFAULT_RESERVE_BACKOFF_MS,
}: {
  readonly client: DynamoDBClient;
  readonly table: string;
  readonly payloads: ObjectStore;
  readonly pageSize?: number;
  readonly reserveAttempts?: number;
  readonly reserveBackoffMs?: number;
}): Promise<Coordinator> => {
  const createIfAbsent = (item: Item) =>
    client
      .send(new PutItemCommand({ TableName: table, Item: item, ConditionExpression: "attribute_not_exists(pk)" }))
      .catch(ignoring("ConditionalCheckFailedException"));
  await createIfAbsent({ ...COUNTER, next: { N: "0" } });
  await createIfAbsent({ ...STATE, size: { N: "0" }, root: { B: rootHash([]) } });

  const read = async (key: Item): Promise<Item | undefined> =>
    (await client.send(new GetItemCommand({ TableName: table, Key: key, ConsistentRead: true }))).Item;

  const reserve = async (count: number, key: string, hash: string, attempt = 1): Promise<bigint> => {
    const first = CounterItem.parse(await read(COUNTER)).next;
    const committed = await client
      .send(
        new TransactWriteItemsCommand({
          TransactItems: [
            {
              Update: {
                TableName: table,
                Key: COUNTER,
                UpdateExpression: "SET #next = :after",
                ConditionExpression: "#next = :before",
                ExpressionAttributeNames: { "#next": "next" },
                ExpressionAttributeValues: {
                  ":before": { N: first.toString() },
                  ":after": { N: (first + BigInt(count)).toString() },
                },
              },
            },
            {
              Put: {
                TableName: table,
                Item: {
                  pk: { S: "batch" },
                  sk: { N: first.toString() },
                  key: { S: key },
                  count: { N: String(count) },
                  hash: { S: hash },
                },
                ConditionExpression: "attribute_not_exists(pk)",
              },
            },
          ],
        }),
      )
      .then(
        () => true,
        (error: unknown) => {
          if (isAwsError(error, "TransactionCanceledException")) {
            return false;
          }
          throw error;
        },
      );
    if (committed) {
      return first;
    }
    if (attempt >= reserveAttempts) {
      throw new Error(
        `could not reserve indices after ${reserveAttempts} attempts: another writer keeps winning, or DynamoDB is throttling`,
      );
    }
    const delay = Math.min(reserveBackoffMs * 2 ** (attempt - 1), MAX_RESERVE_BACKOFF_MS);
    await sleep(delay / 2 + Math.random() * (delay / 2));
    return reserve(count, key, hash, attempt + 1);
  };

  const queryBatches = async (condition: string, values: Item, forward: boolean, limit: number | undefined): Promise<readonly Batch[]> => {
    const batches: Batch[] = [];
    let start: Item | undefined;
    for (;;) {
      const page = await client.send(
        new QueryCommand({
          TableName: table,
          KeyConditionExpression: `pk = :batch AND ${condition}`,
          ExpressionAttributeValues: { ":batch": { S: "batch" }, ...values },
          ScanIndexForward: forward,
          Limit: limit ?? pageSize,
          ConsistentRead: true,
          ...(start === undefined ? {} : { ExclusiveStartKey: start }),
        }),
      );
      batches.push(...BatchItems.parse(page.Items));
      if (limit !== undefined || page.LastEvaluatedKey === undefined) {
        return batches;
      }
      start = page.LastEvaluatedKey;
    }
  };


  const batchOf = async ({ firstIndex, key, count, hash }: Batch): Promise<SequencedBatch> => {
    const stored = await payloads.get(key);
    if (stored === undefined) {
      throw new Error(`missing sequenced batch ${key}`);
    }
    return { firstIndex, entries: decodeSequencedBatch({ key, stored, count, hash }) };
  };

  return {
    sequence: async (entries) => {
      if (entries.length === 0) {
        return CounterItem.parse(await read(COUNTER)).next;
      }
      const key = `.state/sequenced/${randomUUID()}`;
      const payload = encodeEntries(entries);
      await payloads.put(key, payload);
      return reserve(entries.length, key, payloadHash(payload));
    },
    readSequenced: async (fromIndex) => {
      const from = { ":from": { N: fromIndex.toString() } };
      const containing = await queryBatches("sk <= :from", from, false, 1);
      const later = await queryBatches("sk > :from", from, true, undefined);
      return Promise.all(
        [...containing, ...later]
          .filter(({ firstIndex, count }) => firstIndex + count > fromIndex)
          .map((batch) => batchOf(batch)),
      );
    },
    forgetSequencedBefore: async (size) => {
      const integrated = (await queryBatches("sk < :size", { ":size": { N: size.toString() } }, true, undefined)).filter(
        ({ firstIndex, count }) => firstIndex + count <= size,
      );
      await Promise.all(
        integrated.map(({ firstIndex }) =>
          client.send(
            new DeleteItemCommand({
              TableName: table,
              Key: { pk: { S: "batch" }, sk: { N: firstIndex.toString() } },
            }),
          ),
        ),
      );
      await payloads.deleteMany(integrated.map(({ key }) => key));
    },
    readTreeState: async (): Promise<TreeState> => {
      const { size, root } = StateItem.parse(await read(STATE));
      return { size, rootHash: root };
    },
    advanceTreeState: (expectedSize, next) =>
      client
        .send(
          new UpdateItemCommand({
            TableName: table,
            Key: STATE,
            UpdateExpression: "SET #size = :next, #root = :root",
            ConditionExpression: "#size = :expected",
            ExpressionAttributeNames: { "#size": "size", "#root": "root" },
            ExpressionAttributeValues: {
              ":next": { N: next.size.toString() },
              ":root": { B: next.rootHash },
              ":expected": { N: expectedSize.toString() },
            },
          }),
        )
        .then(
          () => true,
          (error: unknown) => {
            if (isAwsError(error, "ConditionalCheckFailedException")) {
              return false;
            }
            throw error;
          },
        ),
  };
};
