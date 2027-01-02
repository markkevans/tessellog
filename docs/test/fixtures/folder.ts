import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const inFolder = async <T>(test: (folder: string) => Promise<T>): Promise<T> => {
  const folder = await mkdtemp(join(tmpdir(), "docs-snippet-"));
  const previous = process.cwd();
  process.chdir(folder);
  try {
    return await test(folder);
  } finally {
    process.chdir(previous);
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  }
};
