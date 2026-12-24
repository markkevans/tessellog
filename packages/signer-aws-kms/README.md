# @tessellog/signer-aws-kms

[Documentation](https://markkevans.github.io/tessellog/) · [API reference](https://markkevans.github.io/tessellog/api/@tessellog/signer-aws-kms/)

Part of [tessellog](https://markkevans.github.io/tessellog/), a TypeScript library for transparency logs. New to transparency logs? Start with the [Overview](https://markkevans.github.io/tessellog/guides/concepts).

Signs a log's checkpoints with an Ed25519 key held in **AWS KMS**, so the log's private key never reaches the writer. Create the key with key spec `ECC_NIST_EDWARDS25519` and key usage `SIGN_VERIFY`, and let the writer call `kms:GetPublicKey` and `kms:Sign` on it.

```sh
npm install @tessellog/signer-aws-kms @aws-sdk/client-kms
```

<!-- snippet: keys/kms.ts -->
```ts
import { KMSClient } from "@aws-sdk/client-kms";
import { createAppender, type LogDriver } from "@tessellog/appender";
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
```

## API

- `createKmsSigner({ client, keyId, name })` resolves with a `NoteSigner` for `createAppender`, plus `verifierKey`, the public key to give to clients, monitors and witnesses. It refuses a key that isn't Ed25519, and checks every signature KMS returns.

See [Keeping the key in AWS KMS](https://markkevans.github.io/tessellog/guides/keys-and-signing#keeping-the-key-in-aws-kms).
