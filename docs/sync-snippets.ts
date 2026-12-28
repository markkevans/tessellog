import { readFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { documentsWithSnippets, withSnippets } from "./snippets.js";

const repo = fileURLToPath(new URL("..", import.meta.url));
const snippets = join(repo, "docs", "snippets");
const read = (path: string): string => readFileSync(join(snippets, path), "utf8");

await Promise.all(
  (await documentsWithSnippets(repo)).map(async (file) => {
    const before = await readFile(file, "utf8");
    const after = withSnippets(before, read);
    if (after !== before) {
      await writeFile(file, after);
      console.log(`synced ${file}`);
    }
  }),
);
