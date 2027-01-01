import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { concatBytes } from "@noble/hashes/utils.js";
import { runCli } from "../src/run.js";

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
  const { url, finished } = await new Promise<{ readonly url: string; readonly finished: Promise<number> }>((resolve, reject) => {
    const finished = runCli({
      args,
      cwd,
      out: (line) => {
        out.push(line);
        const url = URL_PATTERN.exec(line)?.[1];
        if (url !== undefined) {
          resolve({ url, finished });
        }
      },
      err: (line) => err.push(line),
      write: () => undefined,
      signal: controller.signal,
    });
    void finished.then((code) => reject(new Error(`exited with ${code}: ${err.join("\n")}`)));
  });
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

export const UNMET_POLICY = "witness X1 x1.example/w+404eb6e7+BI7UVG0PQqXiEvOtLy09HbMUsqo7VtvTPnfoEgtBSviu\nquorum X1\n";

const AS_A_WITNESS = "as a witness:";

export const cosignerKey = async (cwd: string, name: string, out: string, extra: readonly string[] = []): Promise<string> => {
  const ran = succeeded(await tessellog(["keygen", "--name", name, "--out", out, ...extra], { cwd }));
  const line = ran.out.find((text) => text.startsWith(AS_A_WITNESS));
  if (line === undefined) {
    throw new Error(`keygen printed no "${AS_A_WITNESS}" line: ${ran.out.join("\n")}`);
  }
  return line.slice(AS_A_WITNESS.length).trim();
};
