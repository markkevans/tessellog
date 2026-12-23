import { createAppender, createMemoryDriver } from "@tessellog/appender";
import { createLogClient } from "@tessellog/client";
import { generateNoteKey, signerFromKey, verifierFromKey } from "@tessellog/core";

const keys = generateNoteKey({ name: "example.com/my-log" });
if (!keys.ok) throw new Error(keys.error);

const appender = createAppender({
  driver: createMemoryDriver(),
  signer: signerFromKey(keys.value.signerKey),
  checkpointInterval: 100,
});

const entry = new TextEncoder().encode("hello, transparency");
const { index } = await appender.add(entry);
await appender.awaitPublication(index);

const client = createLogClient({
  fetcher: appender.reader,
  logVerifier: verifierFromKey(keys.value.verifierKey),
});
const verified = await client.verifyEntry({ entry, index });
if (!verified.ok) throw new Error(verified.error);
console.log(`entry ${index} is in the log`);

await appender.shutdown();
