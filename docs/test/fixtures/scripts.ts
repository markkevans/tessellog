import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const docs = fileURLToPath(new URL("../..", import.meta.url));
const tsx = join(docs, "node_modules", ".bin", "tsx");

export const snippetPath = (path: string): string => join(docs, "snippets", path);

export type Run = { readonly code: number; readonly stdout: string; readonly stderr: string };

export type RunOptions = {
  readonly cwd: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
};

export const runSnippet = (path: string, { cwd, args = [], env = {} }: RunOptions): Promise<Run> =>
  new Promise((resolve) => {
    execFile(tsx, [snippetPath(path), ...args], { cwd, env: { ...process.env, ...env } }, (error, stdout, stderr) => {
      resolve({ code: typeof error?.code === "number" ? error.code : 0, stdout, stderr });
    });
  });

export type Started = { readonly output: () => string; readonly stop: () => Promise<number | null> };

export const startSnippet = (path: string, { cwd, args = [], env = {} }: RunOptions): Started => {
  const child = spawn(tsx, [snippetPath(path), ...args], { cwd, env: { ...process.env, ...env } });
  const chunks: string[] = [];
  child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => chunks.push(chunk.toString()));
  const exited = once(child, "exit").then(([code]: unknown[]) => (typeof code === "number" ? code : null));
  return {
    output: () => chunks.join(""),
    stop: async () => {
      child.kill("SIGTERM");
      return exited;
    },
  };
};
