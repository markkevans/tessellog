import { KMSClient } from "@aws-sdk/client-kms";
import { createAppender } from "@tessellog/appender";
import type { LogDriver } from "@tessellog/appender/driver";
import { createKmsSigner } from "@tessellog/signer-aws-kms";

export const appenderSigningWithKms = async (driver: LogDriver) => {
  const signer = await createKmsSigner({
    client: new KMSClient({ region: "eu-west-2" }),
    keyId: "alias/my-log",
    name: "example.com/my-log",
  });
  console.log(`give clients this verifier key: ${signer.verifierKey}`);
  return createAppender({ driver, signer });
};
