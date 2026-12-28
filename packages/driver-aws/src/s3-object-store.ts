import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { sameContent, type ObjectStore } from "@tessellog/driver-object-store";
import { z } from "zod";

const DELETE_BATCH = 1000;

const chunks = <T>(items: readonly T[], size: number): readonly (readonly T[])[] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

const isNamed = (error: unknown, name: string): boolean =>
  typeof error === "object" && error !== null && "name" in error && error.name === name;

const isMissingKey = (error: unknown): boolean => isNamed(error, "NoSuchKey");

const lostRace = (error: unknown): boolean => {
  if (isNamed(error, "PreconditionFailed")) {
    return true;
  }
  return isNamed(error, "ConditionalRequestConflict");
};

type Stored = { readonly data: Uint8Array; readonly etag: string };

export const createS3ObjectStore = ({
  client,
  bucket,
}: {
  readonly client: S3Client;
  readonly bucket: string;
}): ObjectStore => {
  const read = async (key: string): Promise<Stored | undefined> => {
    const response = await client
      .send(new GetObjectCommand({ Bucket: bucket, Key: key }))
      .catch((error: unknown) => {
        if (isMissingKey(error)) {
          return undefined;
        }
        throw error;
      });
    return response?.Body === undefined
      ? undefined
      : { data: new Uint8Array(await response.Body.transformToByteArray()), etag: z.string().parse(response.ETag) };
  };
  const putIf = (key: string, data: Uint8Array, condition: { readonly IfNoneMatch: string } | { readonly IfMatch: string }) =>
    client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: data, ...condition })).then(
      () => true,
      (error: unknown) => {
        if (lostRace(error)) {
          return false;
        }
        throw error;
      },
    );
  const listFrom = async (prefix: string, token: string | undefined): Promise<readonly string[]> => {
    const { Contents = [], NextContinuationToken } = await client.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }),
    );
    const keys = Contents.map(({ Key }) => z.string().parse(Key));
    return NextContinuationToken === undefined ? keys : [...keys, ...(await listFrom(prefix, NextContinuationToken))];
  };
  return {
  get: async (key) => (await read(key))?.data,
  put: async (key, data) => {
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: data }));
  },
  create: (key, data) => putIf(key, data, { IfNoneMatch: "*" }),
  replace: async (key, data, expected) => {
    const current = await read(key);
    if (!sameContent(current?.data, expected)) {
      return false;
    }
    return putIf(key, data, current === undefined ? { IfNoneMatch: "*" } : { IfMatch: current.etag });
  },
  delete: async (key) => {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  },
  deleteMany: async (keys) => {
    const results = await Promise.all(
      chunks(keys, DELETE_BATCH).map((batch) =>
        client.send(
          new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true },
          }),
        ),
      ),
    );
    const failed = results.flatMap(({ Errors }) => Errors ?? []);
    if (failed.length > 0) {
      throw new Error(`could not delete ${failed.length} objects, first ${failed[0]?.Key}: ${failed[0]?.Code}`);
    }
  },
  list: (prefix) => listFrom(prefix, undefined),
};
};
