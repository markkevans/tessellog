import { parseArgs } from "node:util";
import { oneshot } from "../src/index.js";

process.on("uncaughtException", (error) => {
  console.error(`cannot run: ${error.message}`);
  process.exit(3);
});

process.chdir(process.env["INIT_CWD"] ?? process.cwd());

const USAGE =
  "usage: posix-oneshot --storage-dir DIR --private-key FILE [--witness-policy FILE] FILE...";
const USAGE_EXIT_CODE = 3;

const { values, positionals } = parseArgs({
  options: {
    "storage-dir": { type: "string" },
    "private-key": { type: "string" },
    "witness-policy": { type: "string" },
  },
  allowPositionals: true,
});

const storageDir = values["storage-dir"];
const privateKeyFile = values["private-key"];

if (storageDir === undefined || privateKeyFile === undefined) {
  console.error(USAGE);
  process.exit(USAGE_EXIT_CODE);
}

const added = await oneshot({
  storageDir,
  privateKeyFile,
  files: positionals,
  witnessPolicyFile: values["witness-policy"],
});
added.forEach(({ file, index }) => {
  console.log(`${file}: ${index}`);
});
