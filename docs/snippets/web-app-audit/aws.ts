import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";

export const LOG_BUCKET = "acme-audit-log";
export const EVIDENCE_BUCKET = "acme-audit-evidence";
export const TABLE = "acme-audit-log";

const emulated = process.env["AWS_ENDPOINT_URL"] !== undefined;

export const s3 = new S3Client({ forcePathStyle: emulated });
export const dynamo = new DynamoDBClient({});
