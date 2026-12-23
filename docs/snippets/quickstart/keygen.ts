import { writeFile } from "node:fs/promises";
import { generateNoteKey } from "@tessellog/core";

const keys = generateNoteKey({ name: "example.com/my-log" });
if (!keys.ok) throw new Error(keys.error);

await writeFile("my-log.key", `${keys.value.signerKey}\n`, { mode: 0o600, flag: "wx" });
await writeFile("my-log.pub", `${keys.value.verifierKey}\n`, { flag: "wx" });
console.log(`verifier key: ${keys.value.verifierKey}`);
