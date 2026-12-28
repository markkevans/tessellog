import { CreateKeyCommand, KMSClient, type KeySpec, type KeyUsageType } from "@aws-sdk/client-kms";

const ENDPOINT = process.env["FLOCI_ENDPOINT"] ?? "http://127.0.0.1:4566";

export const flociKms = (): KMSClient =>
  new KMSClient({ endpoint: ENDPOINT, region: "us-east-1", credentials: { accessKeyId: "test", secretAccessKey: "test" } });

export const freshKey = async (client: KMSClient, keySpec: KeySpec, keyUsage: KeyUsageType = "SIGN_VERIFY"): Promise<string> => {
  const { KeyMetadata } = await client.send(new CreateKeyCommand({ KeyUsage: keyUsage, KeySpec: keySpec }));
  const keyId = KeyMetadata?.KeyId;
  if (keyId === undefined) {
    throw new Error("Floci created a key without an ID");
  }
  return keyId;
};

export const withKms = async (test: (client: KMSClient) => Promise<void>): Promise<void> => {
  const client = flociKms();
  try {
    await test(client);
  } finally {
    client.destroy();
  }
};

export const replacingOutput = (client: KMSClient, command: string, replace: <T extends object>(output: T) => T): void => {
  client.middlewareStack.add(
    (next, context) => async (args) => {
      const result = await next(args);
      return context.commandName === command ? { ...result, output: replace(result.output) } : result;
    },
    { step: "initialize" },
  );
};
