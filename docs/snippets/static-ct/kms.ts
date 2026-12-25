import { KMSClient } from "@aws-sdk/client-kms";
import { createKmsRFC6962Signer } from "@tessellog/signer-aws-kms";

export const ctSignerInKms = () =>
  createKmsRFC6962Signer({
    client: new KMSClient({ region: "eu-west-2" }),
    keyId: "alias/ct-2026h1",
    name: "ct.example.com/2026h1",
  });
