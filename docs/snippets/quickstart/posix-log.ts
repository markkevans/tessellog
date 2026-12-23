import { readFile } from "node:fs/promises";
import { createAppender } from "@tessellog/appender";
import { signerFromKey } from "@tessellog/core";
import { openPosixDriver } from "@tessellog/driver-posix";

const driver = await openPosixDriver({ root: "./my-log" });
const appender = createAppender({ driver, signer: signerFromKey(await readFile("my-log.key", "utf8")) });

const added = await Promise.all(
  ["first", "second", "third"].map((text) => appender.add(new TextEncoder().encode(text))),
);
console.log(added.map(({ index }) => index));

await appender.shutdown();
await driver.close();
