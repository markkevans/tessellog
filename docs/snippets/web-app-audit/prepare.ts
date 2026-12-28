import { CreateBucketCommand, HeadBucketCommand } from "@aws-sdk/client-s3";
import { createTessellogTable } from "@tessellog/driver-aws";
import { dynamo, EVIDENCE_BUCKET, LOG_BUCKET, s3, TABLE } from "./aws.js";

const createBucket = async (bucket: string): Promise<void> => {
  const exists = await s3.send(new HeadBucketCommand({ Bucket: bucket })).then(
    () => true,
    (error: unknown) => {
      if (error instanceof Error && error.name === "NotFound") {
        return false;
      }
      throw error;
    },
  );
  if (!exists) {
    await s3.send(new CreateBucketCommand({ Bucket: bucket }));
  }
};

await createBucket(LOG_BUCKET);
await createBucket(EVIDENCE_BUCKET);
await createTessellogTable({ client: dynamo, table: TABLE });
console.log(`ready: buckets ${LOG_BUCKET} and ${EVIDENCE_BUCKET}, table ${TABLE}`);
