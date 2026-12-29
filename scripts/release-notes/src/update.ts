import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { mergeChangelogs, releaseNotes, type PackageChangelog } from "./merge.js";

const TITLE = /^# (\S+)\n/;

const isNotFound = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";

const readIfPresent = (path: string): Promise<string | undefined> =>
  readFile(path, "utf8").catch((error: unknown) => {
    if (isNotFound(error)) {
      return undefined;
    }
    throw error;
  });

export const readUpgrading = async (root: string): Promise<string> => (await readIfPresent(join(root, "UPGRADING.md"))) ?? "";

const readChangelog = async (path: string): Promise<readonly PackageChangelog[]> => {
  const markdown = await readIfPresent(path);
  if (markdown === undefined) {
    return [];
  }
  const [, name] = TITLE.exec(markdown) ?? [];
  if (name === undefined) {
    throw new Error(`${path} has no "# package" title`);
  }
  return [{ name, markdown }];
};

export const readPackageChangelogs = async (root: string): Promise<readonly PackageChangelog[]> => {
  const directories = await readdir(join(root, "packages"));
  const found = await Promise.all(directories.map((directory) => readChangelog(join(root, "packages", directory, "CHANGELOG.md"))));
  return found.flat().sort((a, b) => a.name.localeCompare(b.name));
};

export const updateChangelog = async ({
  root,
  notes,
}: {
  readonly root: string;
  readonly notes?: { readonly version: string; readonly path: string };
}): Promise<void> => {
  const changelogs = await readPackageChangelogs(root);
  const upgrading = await readUpgrading(root);
  await writeFile(join(root, "CHANGELOG.md"), mergeChangelogs(changelogs, upgrading));
  if (notes !== undefined) {
    await writeFile(notes.path, releaseNotes(changelogs, notes.version, upgrading));
  }
};
