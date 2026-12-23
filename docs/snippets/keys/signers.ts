import { createAppender, createMemoryDriver } from "@tessellog/appender";
import { signerFromKey } from "@tessellog/core";

const appender = createAppender({
  driver: createMemoryDriver(),
  signer: signerFromKey(process.env["LOG_PRIVATE_KEY"] ?? ""),
  additionalSigners: [signerFromKey(process.env["LOG_NEXT_PRIVATE_KEY"] ?? "")],
});
await appender.shutdown();
