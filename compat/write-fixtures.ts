import { access } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { writePosixStores } from "./writers/posix.js";

const fixtures = fileURLToPath(new URL("format-1", import.meta.url));

const writers = [{ name: "posix", write: writePosixStores }];

for (const { name, write } of writers) {
  const directory = join(fixtures, name);
  const exists = await access(directory).then(
    () => true,
    () => false,
  );
  if (exists) {
    console.log(`${directory} already exists: fixtures are never rewritten (ADR 19)`);
  } else {
    await write(directory);
    console.log(`wrote ${directory}`);
  }
}
