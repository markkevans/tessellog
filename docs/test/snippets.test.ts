import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { embeddedSnippets, withSnippets } from "../snippets.js";

const repo = fileURLToPath(new URL("../..", import.meta.url));
const snippets = join(repo, "docs", "snippets");

const markdownFiles = async (): Promise<readonly string[]> => {
  const guides = (await readdir(join(repo, "docs", "guides"))).map((name) => join(repo, "docs", "guides", name));
  const readmesIn = async (folder: string): Promise<readonly string[]> =>
    (await readdir(join(repo, folder), { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map(({ name }) => join(repo, folder, name, "README.md"));
  return [
    join(repo, "README.md"),
    join(repo, "docs", "README.md"),
    join(repo, "docs", "index.md"),
    join(repo, "examples", "README.md"),
    ...guides,
    ...(await readmesIn("packages")),
    ...(await readmesIn("examples")),
  ].filter((file) => file.endsWith(".md"));
};

const documents = await Promise.all(
  (await markdownFiles()).map(async (file) => ({ file, text: await readFile(file, "utf8") })),
);

const embedded = documents.flatMap(({ file, text }) =>
  embeddedSnippets(text).map((snippet) => ({ ...snippet, document: relative(repo, file) })),
);

describe("documentation snippets", () => {
  it("embeds at least one snippet", () => {
    expect(embedded.length).toBeGreaterThan(0);
  });

  it.each(embedded.map((snippet) => [`${snippet.document} → ${snippet.path}`, snippet] as const))(
    "keeps %s in sync with its source file (run pnpm --filter @tessellog/docs sync)",
    async (_, { path, code }) => {
      expect(code).toBe((await readFile(join(snippets, path), "utf8")).trimEnd());
    },
  );

  it.each(["quickstart/memory-log.ts", "core/proofs.ts", "keys/generate.ts", "client/verify-over-http.ts", "witnessing/policy.ts", "witnessing/mirroring.ts", "privacy/salted-commitments.ts", "keys/witness-keys.ts", "understanding/proofs.ts", "understanding/checkpoint.ts"])(
    "runs %s without error",
    async (path) => {
      await expect(import(join(snippets, path))).resolves.toBeDefined();
    },
  );

  it("has no TypeScript block that is not a checked snippet", () => {
    const unchecked = documents.flatMap(({ file, text }) =>
      [...text.matchAll(/(?<!-->\n)```ts\n/g)].map(() => relative(repo, file)),
    );
    expect(unchecked).toEqual([]);
  });

  it("embeds every snippet file somewhere", async () => {
    const files = (await readdir(snippets, { recursive: true })).filter((name) => /\.(?:ts|html)$/.test(name));
    const used = new Set(embedded.map(({ path }) => path));
    expect(files.filter((file) => !used.has(file))).toEqual([]);
  });
});

describe("syncing snippets into markdown", () => {
  const page = "Intro\n\n<!-- snippet: web/page.html -->\n```html\n<p>old</p>\n```\n\nOutro\n";

  it("finds a snippet in any language", () => {
    expect(embeddedSnippets(page)).toEqual([{ path: "web/page.html", code: "<p>old</p>" }]);
  });

  it("replaces a snippet's code and keeps its language", () => {
    expect(withSnippets(page, () => "<p>new</p>\n")).toBe(
      "Intro\n\n<!-- snippet: web/page.html -->\n```html\n<p>new</p>\n```\n\nOutro\n",
    );
  });
});
