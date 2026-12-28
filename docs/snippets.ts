import { readdir } from "node:fs/promises";
import { join } from "node:path";

export type EmbeddedSnippet = {
  readonly path: string;
  readonly code: string;
};

const MARKER = /<!-- snippet: (\S+) -->\n```(\w+)\n(?:([\s\S]*?)\n)?```/g;

export const embeddedSnippets = (markdown: string): readonly EmbeddedSnippet[] =>
  [...markdown.matchAll(MARKER)].map(([, path = "", , code = ""]) => ({ path, code }));

export const withSnippets = (markdown: string, read: (path: string) => string): string =>
  markdown.replace(
    MARKER,
    (_, path: string, language: string) => `<!-- snippet: ${path} -->\n\`\`\`${language}\n${read(path).trimEnd()}\n\`\`\``,
  );

const readmesIn = async (folder: string): Promise<readonly string[]> =>
  (await readdir(folder, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map(({ name }) => join(folder, name, "README.md"));

export const documentsWithSnippets = async (repo: string): Promise<readonly string[]> =>
  [
    join(repo, "README.md"),
    join(repo, "docs", "README.md"),
    join(repo, "docs", "index.md"),
    join(repo, "examples", "README.md"),
    ...(await readdir(join(repo, "docs", "guides"))).map((name) => join(repo, "docs", "guides", name)),
    ...(await readmesIn(join(repo, "packages"))),
    ...(await readmesIn(join(repo, "examples"))),
  ].filter((file) => file.endsWith(".md"));
