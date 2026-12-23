import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { parsePolicy, parseSignerKey } from "@tessellog/core";
import { startHttpLog } from "../src/index.js";

process.on("uncaughtException", (error) => {
  console.error(`cannot run: ${error.message}`);
  process.exit(3);
});

process.chdir(process.env["INIT_CWD"] ?? process.cwd());

const USAGE =
  "usage: http-log --storage-dir DIR --private-key FILE [--port 2024] [--host 127.0.0.1] [--checkpoint-interval-ms 1000]\n" +
  "                [--witness-policy FILE]";
const USAGE_EXIT_CODE = 3;

const { values } = parseArgs({
  options: {
    "storage-dir": { type: "string" },
    "private-key": { type: "string" },
    port: { type: "string", default: "2024" },
    host: { type: "string", default: "127.0.0.1" },
    "checkpoint-interval-ms": { type: "string", default: "1000" },
    "witness-policy": { type: "string" },
  },
});

const storageDir = values["storage-dir"];
const privateKeyFile = values["private-key"];
if (storageDir === undefined || privateKeyFile === undefined) {
  console.error(USAGE);
  process.exit(USAGE_EXIT_CODE);
}

const signer = parseSignerKey((await readFile(privateKeyFile, "utf8")).trim());
if (!signer.ok) {
  console.error(`invalid private key in ${privateKeyFile}: ${signer.error}`);
  process.exit(USAGE_EXIT_CODE);
}

const policyFile = values["witness-policy"];
const policy = policyFile === undefined ? undefined : parsePolicy(await readFile(policyFile, "utf8"));
if (policy !== undefined && !policy.ok) {
  console.error(`invalid witness policy in ${policyFile}: ${policy.error}`);
  process.exit(USAGE_EXIT_CODE);
}

const log = await startHttpLog({
  storageDir,
  signer: signer.value,
  port: Number(values.port),
  host: values.host,
  appender: {
    checkpointInterval: Number(values["checkpoint-interval-ms"]),
    ...(policy === undefined ? {} : { witnessing: { policy: policy.value } }),
  },
});
console.log(`serving ${signer.value.name} at ${log.url}`);

const stop = async (): Promise<void> => {
  await log.close();
  process.exit(0);
};
process.once("SIGINT", () => void stop());
process.once("SIGTERM", () => void stop());
