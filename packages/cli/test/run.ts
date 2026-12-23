import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { concatBytes } from "@noble/hashes/utils.js";
import { runCli } from "../src/index.js";

export type Ran = {
  readonly code: number;
  readonly out: readonly string[];
  readonly err: readonly string[];
  readonly stdout: Uint8Array;
};

export const tessellog = async (
  args: readonly string[],
  { cwd }: { readonly cwd: string },
): Promise<Ran> => {
  const out: string[] = [];
  const err: string[] = [];
  const written: Uint8Array[] = [];
  const code = await runCli({
    args,
    cwd,
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    write: (bytes) => written.push(bytes),
    signal: new AbortController().signal,
  });
  return { code, out, err, stdout: concatBytes(...written) };
};

export type Running = {
  readonly url: string;
  readonly out: readonly string[];
  readonly err: readonly string[];
  readonly stop: () => Promise<number>;
};

const URL_PATTERN = /(http:\/\/\S+)/;

export const started = async (args: readonly string[], { cwd }: { readonly cwd: string }): Promise<Running> => {
  const controller = new AbortController();
  const out: string[] = [];
  const err: string[] = [];
  const listeners: { resolve: (url: string) => void; reject: (error: Error) => void }[] = [];
  const listening = new Promise<string>((resolve, reject) => listeners.push({ resolve, reject }));
  const finished = runCli({
    args,
    cwd,
    out: (line) => {
      out.push(line);
      const url = URL_PATTERN.exec(line)?.[1];
      if (url !== undefined) {
        listeners.forEach(({ resolve }) => resolve(url));
      }
    },
    err: (line) => err.push(line),
    write: () => undefined,
    signal: controller.signal,
  });
  void finished.then((code) => listeners.forEach(({ reject }) => reject(new Error(`exited with ${code}: ${err.join("\n")}`))));
  const url = await listening;
  return {
    url,
    out,
    err,
    stop: () => {
      controller.abort();
      return finished;
    },
  };
};

export const withFolder = async (test: (folder: string) => Promise<void>): Promise<void> => {
  const folder = await mkdtemp(join(tmpdir(), "tessellog-cli-"));
  try {
    await test(folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
};

export const succeeded = (ran: Ran): Ran => {
  if (ran.code !== 0) {
    throw new Error(`tessellog exited with ${ran.code}: ${ran.err.join("\n")}`);
  }
  return ran;
};

export const logKeys = async (cwd: string, name = "example.com/log"): Promise<void> => {
  succeeded(await tessellog(["keygen", "--name", name, "--out", "log"], { cwd }));
};
